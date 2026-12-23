import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PayPalClient } from "@haben/import";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";
import { alsPayPal } from "./test-verbindung.ts";

/*
 * Geldtransit über die gemeinsame Referenz (#1949): PayPal nennt an der Bankgutschrift und an der Auszahlung die Kennung,
 * unter der die Bank den Umsatz führt (`bank_reference_id`). Der Abruf läuft über den echten `PayPalClient` gegen eine
 * nachgebaute API, der Kontoauszug über den Dateiimport. Kennungen, Namen und Beträge sind erfunden.
 */

type Zeile = { id: string; code: string; betrag: string; tag?: string; bankReferenz?: string; zahlung?: string };
type Umsatz = { tag?: string; name?: string; zweck: string; betrag: string; kundenreferenz?: string };

const JETZT = new Date("2026-11-20T10:00:00Z");
/** Drei gleich hohe Zahlungen an einem Tag; die Bank bucht sie zwei Tage später in anderer Reihenfolge ab */
const KENNUNGEN = ["1234567890121", "1234567890122", "1234567890123"];
const AUSZAHLUNG = "12345678901234567";

const gutschrift = (kennung: string, mehr: Partial<Zeile> = {}): Zeile => ({
  id: `GUT${kennung}`,
  code: "T0300",
  betrag: "6.99",
  bankReferenz: kennung,
  zahlung: `ZAHL${kennung}`,
  ...mehr,
});
const zahlung = (kennung: string): Zeile => ({ id: `ZAHL${kennung}`, code: "T0003", betrag: "-6.99" });
const lastschrift = (kennung: string, mehr: Partial<Umsatz> = {}): Umsatz => ({
  zweck: `${kennung}/PP.1234.PP/. Beispiel GmbH, Ihr Einkauf bei Beispiel GmbH EREF: ${kennung} MREF: ABCD1234`,
  betrag: "-6,99",
  ...mehr,
});

const VARIANTEN = [
  ["SKR03", "ist", { "1200": -2097, "1360": 0, "1361": 2097 }],
  ["SKR04", "soll", { "1800": -2097, "1460": 0, "1461": 2097 }],
] as const;

describe.skipIf(!testDatabaseUrl)("Geldtransit über die Bankreferenz von PayPal (Postgres, #1949)", () => {
  let paypal: ReturnType<typeof alsPayPal>;
  let bank: typeof import("../bank/index.ts");
  let bestaetigen: typeof import("../bank/bestaetigen.ts");
  let documents: typeof import("../belege/documents.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let rows: Zeile[] = [];
  let abrufe = 0;

  const api = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname === "/v1/oauth2/token") return Response.json({ access_token: "token", expires_in: 3600 });
    if (url.pathname === "/v1/reporting/balances") return Response.json({ account_id: "BEISPIELHAENDLER1" });
    return Response.json({
      transaction_details: rows.map((z) => ({
        transaction_info: {
          transaction_id: z.id,
          transaction_event_code: z.code,
          transaction_initiation_date: `${z.tag ?? "2026-11-10"}T10:00:00Z`,
          transaction_amount: { currency_code: "EUR", value: z.betrag },
          transaction_status: z.code === "T0300" ? "P" : "S",
          ...(z.bankReferenz ? { bank_reference_id: z.bankReferenz } : {}),
          ...(z.zahlung ? { paypal_reference_id: z.zahlung, paypal_reference_id_type: "TXN" } : {}),
        },
      })),
      page: 1,
      total_pages: 1,
    });
  }) as typeof fetch;

  beforeAll(async () => {
    sql = await setupTestDb();
    paypal = alsPayPal(await import("./index.ts"));
    bank = await import("../bank/index.ts");
    bestaetigen = await import("../bank/bestaetigen.ts");
    documents = await import("../belege/documents.ts");
    paypal.setPayPalClientFactory((options) => new PayPalClient({ ...options, fetch: api, now: () => JETZT.getTime(), sleep: async () => {} }));
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Firma, PayPal-Konto mit diesen Zeilen aus dem Abruf und ein Girokonto mit diesen Umsätzen */
  async function stand(paypalZeilen: Zeile[], bankUmsaetze: Umsatz[], [kontenrahmen, versteuerung] = ["SKR03", "ist"]) {
    await leeren(sql)`truncate psp_connections, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, documents,
      contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', ${kontenrahmen!}, ${versteuerung!})`;
    await paypal.savePayPalConnection(actor, { clientId: "AaBbCcDdEeFf1234", clientSecret: "geheim-geheim-geheim", fetchFrom: "2026-11-01" });
    await abrufen(paypalZeilen);
    await auszug(bankUmsaetze);
  }

  async function abrufen(zeilen: Zeile[]) {
    rows = zeilen;
    const ergebnis = await paypal.syncPayPal(actor, new Date(JETZT.getTime() + ++abrufe * 1000));
    expect(ergebnis.error).toBeNull();
    return ergebnis;
  }

  async function auszug(umsaetze: Umsatz[]) {
    const kopf = `"Girokonto";"DE12120300001234567890"\n""\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
    const zeilen = umsaetze.map(({ tag = "12.11.26", name = "PayPal Europe S.a.r.l. et Cie S.C.A", zweck, betrag, kundenreferenz = "" }) => {
      const aus = betrag.startsWith("-");
      const felder = [
        tag,
        tag,
        "Gebucht",
        aus ? "Nordlicht" : name,
        aus ? name : "Nordlicht",
        zweck,
        aus ? "Ausgang" : "Eingang",
        "",
        betrag,
        "",
        "",
        kundenreferenz,
      ];
      return felder.map((f) => `"${f}"`).join(";");
    });
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(`﻿${kopf}${zeilen.join("\n")}\n`), filename: "dkb.csv" }, null);
  }

  const id = async (muster: string) => {
    const treffer = await sql<
      { id: string }[]
    >`select id from bank_transactions where bank_reference = ${muster} or purpose like ${`%${muster}%`} order by purpose`;
    expect(treffer).toHaveLength(1);
    return treffer[0]!.id;
  };
  const lastschriftId = (kennung: string) => id(`EREF: ${kennung}`);
  const detail = async (transactionId: string) => (await bank.transactionDetail(transactionId))!;
  const liste = async () => {
    const konten = await bank.listAccounts();
    const umsaetze = await bank.listTransactions(
      konten.map((k) => k.id),
      "alle",
      "",
    );
    const { mitHinweisen } = await import("../bank/umsatzauswahl.ts");
    return new Map((await mitHinweisen(umsaetze, await bank.openItems(), await bank.ownAccounts(), konten)).map((z) => [z.id, z]));
  };

  it.each(VARIANTEN)("%s, %s: gleich hohe Lastschriften bekommen je ihr eigenes Gegenstück und lassen sich gemeinsam bestätigen", async (kr, art, salden) => {
    await stand(
      KENNUNGEN.flatMap((k) => [zahlung(k), gutschrift(k)]),
      KENNUNGEN.toReversed().map((k) => lastschrift(k)),
      [kr, art],
    );
    const zeilen = await liste();
    const ids: string[] = [];
    for (const kennung of KENNUNGEN) {
      const [von, zu] = [await lastschriftId(kennung), await id(`GUT${kennung}`)];
      ids.push(von);
      expect((await detail(von)).direct).toMatchObject({
        kind: "geldtransit",
        reasons: [`Dieselbe Referenz wie der Umsatz auf dem Konto PayPal: ${kennung}`],
        counterpart: { id: zu, ueberReferenz: true },
      });
      // Von der Seite des PayPal-Kontos aus dasselbe Paar
      expect((await detail(zu)).direct).toMatchObject({ kind: "geldtransit", counterpart: { id: von, ueberReferenz: true } });
      expect(zeilen.get(von)).toMatchObject({
        hint: "vorschlag",
        suggestion: null,
        bestaetigung: { text: "Geldtransit mit PayPal", transfer: { transactionId: von, counterpartId: zu } },
      });
    }
    expect(await bestaetigen.bestaetigeVorschlaege(actor, ids)).toBe(6);
    const konten = await sql<{ account: string; saldo: number }[]>`select account, sum(debit - credit)::int as saldo from journal_lines group by account`;
    expect(Object.fromEntries(konten.map((k) => [k.account, k.saldo]))).toEqual(salden);
    // Offen bleiben nur die Zahlungen an den Händler im PayPal-Konto
    expect([...(await liste()).values()].filter((z) => z.open !== 0).map((z) => z.amount)).toEqual([-699, -699, -699]);
  });

  it("verbindet die Auszahlung aufs Bankkonto von beiden Seiten, auch mehr als fünf Tage auseinander", async () => {
    await stand(
      [
        { id: "AUS1", code: "T0403", betrag: "-50.00", tag: "2026-11-03", bankReferenz: AUSZAHLUNG },
        { id: "AUS2", code: "T0403", betrag: "-50.00", tag: "2026-11-11", bankReferenz: "12345678901234568" },
      ],
      [{ zweck: `INSTANT TRANSFER EREF: ${AUSZAHLUNG}`, betrag: "50,00" }],
    );
    const eingang = await id("INSTANT TRANSFER");
    // Über Betrag und Datum wäre es AUS2 vom Vortag
    expect((await detail(eingang)).direct?.counterpart).toMatchObject({ id: await id("AUS1") });
    expect((await detail(await id("AUS1"))).direct?.counterpart).toMatchObject({ id: eingang });
  });

  it("liest die Kennung auch aus der Kundenreferenz des Kontoauszugs", async () => {
    await stand([gutschrift(KENNUNGEN[0]!), gutschrift(KENNUNGEN[1]!)], [{ zweck: "Einkauf Kundenreferenz", betrag: "-6,99", kundenreferenz: KENNUNGEN[1]! }]);
    expect((await detail(await id("Einkauf Kundenreferenz"))).direct?.counterpart).toMatchObject({ id: await id(`GUT${KENNUNGEN[1]}`), ueberReferenz: true });
  });

  it("ohne Treffer bleibt der Vorschlag über Betrag und Datum, und die Liste bietet nichts zum Bestätigen an", async () => {
    const [eins, zwei] = [KENNUNGEN[0]!, KENNUNGEN[1]!];
    // Die Bank nennt eine Kennung, zu der es im PayPal-Konto nichts gibt; eine Zeile kam ohne Bankreferenz
    await stand([gutschrift(eins, { bankReferenz: undefined })], [lastschrift(zwei)]);
    const umsatz = await lastschriftId(zwei);
    const { direct } = await detail(umsatz);
    expect(direct).toMatchObject({
      reasons: ["Gegenpartei ist dein Zahlungsdienstleister PayPal"],
      counterpart: { id: await id(`GUT${eins}`) },
    });
    expect(direct?.counterpart).not.toHaveProperty("ueberReferenz");
    expect((await liste()).get(umsatz)).toMatchObject({ bestaetigung: null });
  });

  it("ein früher ohne Bankreferenz abgerufener Umsatz bekommt sie beim erneuten Abruf nicht, und der Abruf meldet keinen Konflikt", async () => {
    const kennung = KENNUNGEN[0]!;
    await stand([gutschrift(kennung, { bankReferenz: undefined })], []);
    expect(await abrufen([gutschrift(kennung)])).toMatchObject({ added: 0 });
    expect(await sql`select end_to_end_id from bank_transactions`).toEqual([{ end_to_end_id: null }]);
  });

  it("schlägt ein schon zugeordnetes Gegenstück und eines mit offenem Dublettenverdacht nicht vor", async () => {
    const kennung = KENNUNGEN[0]!;
    // Ein Verdacht braucht zwei Importe, die nicht beide Umsätze enthalten
    await stand([zahlung(kennung)], [lastschrift(kennung)]);
    await abrufen([gutschrift(kennung)]);
    const [umsatz, gegen] = [await lastschriftId(kennung), await id(`GUT${kennung}`)];
    const [verdacht] = await sql<{ id: string }[]>`insert into bank_duplicate_reviews (transaction_id, original_transaction_id)
      values (${gegen}, ${await id(`ZAHL${kennung}`)}) returning id`;
    expect((await detail(umsatz)).direct).toBeNull();
    expect((await liste()).get(umsatz)?.bestaetigung).toBeNull();
    await bank.decideDuplicate(actor, { id: verdacht!.id, decision: "distinct", requestId: randomUUID() });
    expect((await detail(umsatz)).direct?.counterpart).toMatchObject({ id: gegen });

    await bank.allocate(actor, { kind: "geldtransit", transactionId: gegen, amount: 699 });
    expect((await detail(umsatz)).direct).toBeNull();
    expect((await liste()).get(umsatz)?.bestaetigung).toBeNull();
  });

  it("geht vor dem Beleg über denselben Betrag: Der Aufwand gehört zur Zahlung im PayPal-Konto", async () => {
    const kennung = KENNUNGEN[0]!;
    await stand([gutschrift(kennung), zahlung(kennung)], []);
    const { id: beleg } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 7]), filename: "beleg.jpg" });
    const angaben = { supplierName: "Beispiel GmbH", supplierUstId: "", invoiceNumber: "B-2026-7", documentDate: "2026-11-10", dueDate: null };
    await documents.updateDocument(
      actor,
      beleg,
      mitKontierung({ ...angaben, category: "software", payment: "bank", note: "", amounts: [{ taxRate: 1900, net: 587, tax: 112 }] }),
    );
    await documents.bookDocument(actor, beleg);
    await auszug([lastschrift(kennung), lastschrift(KENNUNGEN[1]!)]);

    const umsatz = await lastschriftId(kennung);
    expect(await detail(umsatz)).toMatchObject({ suggestions: [], dauerbelege: [], direct: { kind: "geldtransit" } });
    // Von Hand bleibt der Beleg wählbar
    expect((await detail(umsatz)).candidates.map((c) => c.id)).toContain(beleg);
    const zeilen = await liste();
    expect(zeilen.get(umsatz)?.bestaetigung?.text).toBe("Geldtransit mit PayPal");
    // Ohne Treffer über die Referenz wie bisher der Beleg
    const andere = await lastschriftId(KENNUNGEN[1]!);
    expect(zeilen.get(andere)?.bestaetigung?.text).toBe("Beleg B-2026-7");
    expect((await detail(andere)).suggestions.map((s) => s.item.id)).toEqual([beleg]);
  });

  it("geht vor der gelernten Kategorie des Händlers, in der Liste und am Umsatz", async () => {
    const name = "Beispiel GmbH";
    const [mit, ohne] = [KENNUNGEN[0]!, KENNUNGEN[1]!];
    await stand(
      [gutschrift(mit)],
      [
        { name, zweck: "Einkauf eins", betrag: "-5,00" },
        { name, zweck: "Einkauf zwei", betrag: "-5,00" },
        lastschrift(mit, { name }),
        lastschrift(ohne, { name }),
      ],
    );
    for (const zweck of ["Einkauf eins", "Einkauf zwei"])
      await bank.allocate(actor, { kind: "kategorie", transactionId: await id(zweck), amount: -500, kategorie: { kategorie: "software", steuersatz: 0 } });
    const zeilen = await liste();
    // Ohne gemeinsame Referenz bleibt das Gelernte der Vorschlag
    expect(zeilen.get(await lastschriftId(ohne))?.bestaetigung).toMatchObject({ input: { kind: "kategorie" } });
    expect(zeilen.get(await lastschriftId(mit))?.bestaetigung?.text).toBe("Geldtransit mit PayPal");
    expect((await detail(await lastschriftId(mit))).direct).toMatchObject({ kind: "geldtransit" });
  });

  it("gilt auch mit dem Händler als Gegenpartei; der Server prüft die Referenz beim Buchen selbst", async () => {
    const [eins, zwei] = [KENNUNGEN[0]!, KENNUNGEN[1]!];
    await stand([gutschrift(eins), gutschrift(zwei)], [lastschrift(eins, { name: "Beispiel GmbH" })]);
    const umsatz = await lastschriftId(eins);
    expect((await detail(umsatz)).direct?.counterpart).toMatchObject({ id: await id(`GUT${eins}`) });
    await expect(bank.allocateTransfer(actor, { transactionId: umsatz, counterpartId: await id(`GUT${zwei}`) })).rejects.toThrow(
      "Auf dem Bankkonto ist nicht der Zahlungsdienstleister die Gegenpartei.",
    );
    await bank.allocateTransfer(actor, { transactionId: umsatz, counterpartId: await id(`GUT${eins}`) });
    expect(await sql`select kind, amount::int from allocations order by amount`).toEqual([
      { kind: "geldtransit", amount: -699 },
      { kind: "geldtransit", amount: 699 },
    ]);
  });

  it("nennen zwei Bankumsätze dieselbe Kennung, bietet die Liste keinen zum Bestätigen an", async () => {
    const kennung = KENNUNGEN[0]!;
    await stand([gutschrift(kennung)], [lastschrift(kennung), lastschrift(kennung, { tag: "13.11.26" })]);
    const zeilen = [...(await liste()).values()].filter((z) => z.amount < 0);
    expect(zeilen.map((z) => z.bestaetigung)).toEqual([null, null]);
  });

  it("nimmt über Betrag und Datum kein Gegenstück, dessen Referenz einen anderen offenen Bankumsatz nennt", async () => {
    const [eins, zwei, drei] = [KENNUNGEN[0]!, KENNUNGEN[1]!, KENNUNGEN[2]!];
    // Zur zweiten Lastschrift fehlt die Bankgutschrift noch; die einzige gehört nach ihrer Referenz zur ersten
    await stand([gutschrift(eins)], [lastschrift(eins), lastschrift(zwei, { tag: "11.11.26" })]);
    const gut = await id(`GUT${eins}`);
    expect((await detail(await lastschriftId(eins))).direct?.counterpart).toMatchObject({ id: gut, ueberReferenz: true });
    expect((await detail(await lastschriftId(zwei))).direct?.counterpart?.id).not.toBe(gut);

    // Vor der Bankreferenz abgerufen (drei): Sie bleibt der Vorschlag, auch wenn die vergebene zeitlich näher liegt
    await stand(
      [gutschrift(eins), gutschrift(drei, { bankReferenz: undefined, tag: "2026-11-08" })],
      [lastschrift(eins), lastschrift(zwei, { tag: "11.11.26" })],
    );
    expect((await detail(await lastschriftId(zwei))).direct?.counterpart).toMatchObject({ id: await id(`GUT${drei}`) });
  });

  it("schlägt zu einer Auszahlung, die noch unterwegs ist, nicht den Eingang einer anderen Auszahlung vor", async () => {
    await stand(
      [
        { id: "AUS1", code: "T0403", betrag: "-50.00", tag: "2026-11-10", bankReferenz: AUSZAHLUNG },
        { id: "AUS2", code: "T0403", betrag: "-50.00", tag: "2026-11-11", bankReferenz: "12345678901234568" },
      ],
      [{ zweck: `INSTANT TRANSFER EREF: ${AUSZAHLUNG}`, betrag: "50,00", tag: "11.11.26" }],
    );
    const eingang = await id("INSTANT TRANSFER");
    expect((await detail(await id("AUS1"))).direct?.counterpart).toMatchObject({ id: eingang, ueberReferenz: true });
    expect((await detail(await id("AUS2"))).direct?.counterpart ?? null).toBeNull();
  });

  it("nennen zwei Bankumsätze dieselbe Kennung, bietet die Liste auch dann keinen an, wenn die Suche nur einen zeigt", async () => {
    const kennung = KENNUNGEN[0]!;
    await stand([gutschrift(kennung)], [lastschrift(kennung), lastschrift(kennung, { tag: "13.11.26", zweck: `Zweiter Einzug EREF: ${kennung}` })]);
    const konten = await bank.listAccounts();
    const gesucht = await bank.listTransactions(
      konten.map((k) => k.id),
      "alle",
      "Zweiter Einzug",
    );
    expect(gesucht).toHaveLength(1);
    const { mitHinweisen } = await import("../bank/umsatzauswahl.ts");
    const [zeile] = await mitHinweisen(gesucht, await bank.openItems(), await bank.ownAccounts(), konten);
    expect(zeile?.bestaetigung).toBeNull();
    await expect(bestaetigen.bestaetigeVorschlaege(actor, [gesucht[0]!.id])).rejects.toThrow("keinen Vorschlag zum Bestätigen");
  });

  it("auf einem Privatkonto bietet die Bankseite nichts an, vom PayPal-Konto aus ist es eine Privateinlage", async () => {
    const kennung = KENNUNGEN[0]!;
    await stand([gutschrift(kennung)], [lastschrift(kennung)]);
    await sql`update bank_accounts set purpose = 'privat' where iban = 'DE12120300001234567890'`;
    const [umsatz, gut] = [await lastschriftId(kennung), await id(`GUT${kennung}`)];
    expect((await detail(umsatz)).direct).toBeNull();
    expect((await liste()).get(umsatz)?.bestaetigung).toBeNull();
    expect((await detail(gut)).direct?.counterpart).toMatchObject({ id: umsatz, ueberReferenz: true, privat: true });
    await bank.allocateTransfer(actor, { transactionId: gut, counterpartId: umsatz });
    const salden = await sql<{ account: string; saldo: number }[]>`select account, sum(debit - credit)::int as saldo from journal_lines group by account`;
    expect(Object.fromEntries(salden.map((k) => [k.account, k.saldo]))).toMatchObject({ "1360": 0, "1361": 699 });
    expect(salden.map((k) => k.account)).not.toContain("1200");
  });

  it("Beleg an der Zahlung im PayPal-Konto und Geldtransit an der Lastschrift: Der Aufwand steht einmal im Journal", async () => {
    const kennung = KENNUNGEN[0]!;
    await stand([gutschrift(kennung), zahlung(kennung)], [lastschrift(kennung)]);
    const { id: beleg } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 8]), filename: "beleg.jpg" });
    const angaben = { supplierName: "Beispiel GmbH", supplierUstId: "", invoiceNumber: "B-2026-8", documentDate: "2026-11-10", dueDate: null };
    await documents.updateDocument(
      actor,
      beleg,
      mitKontierung({ ...angaben, category: "software", payment: "bank", note: "", amounts: [{ taxRate: 1900, net: 587, tax: 112 }] }),
    );
    await documents.bookDocument(actor, beleg);
    await bestaetigen.bestaetigeVorschlaege(actor, [await lastschriftId(kennung)]);
    await bank.allocate(actor, { kind: "document", transactionId: await id(`ZAHL${kennung}`), documentId: beleg, amount: -699 });
    const salden = await sql<{ account: string; saldo: number }[]>`select account, sum(debit - credit)::int as saldo from journal_lines group by account`;
    expect(Object.fromEntries(salden.map((k) => [k.account, k.saldo]))).toEqual({
      "1200": -699,
      "1360": 0,
      "1361": 0,
      "1576": 112,
      "1600": 0,
      "4964": 587,
    });
  });

  it("schlägt neben dem Treffer auch keinen Dauerbeleg vor, ohne Treffer schon", async () => {
    const [mit, ohne] = [KENNUNGEN[0]!, KENNUNGEN[1]!];
    await stand([gutschrift(mit)], [lastschrift(mit), lastschrift(ohne)]);
    const { createDauerbeleg } = await import("../belege/dauerbelege.ts");
    const { runDueDauerbelege } = await import("../belege/dauerbelege-lauf.ts");
    await createDauerbeleg(
      actor,
      {
        name: "Abo Beispiel",
        supplierName: "Beispiel GmbH",
        supplierUstId: "DE 811 907 980",
        reference: "ABO-7",
        payment: "bank",
        amounts: [{ category: "software", taxRate: 1900, net: 587, tax: 112 }],
        taxShown: true,
        note: "",
        recurrence: "P1M",
        nextDate: "2026-11-10",
        endDate: null,
        dueDays: 3,
      },
      { bytes: new TextEncoder().encode("%PDF-1.4\n% Abo\n%%EOF\n"), filename: "abo.pdf" },
    );
    expect(await runDueDauerbelege("2026-11-10")).toEqual({ created: 1, errors: [] });
    expect((await detail(await lastschriftId(ohne))).dauerbelege).toHaveLength(1);
    expect((await detail(await lastschriftId(mit))).dauerbelege).toEqual([]);
  });

  it("schlägt vom PayPal-Konto aus keinen Bankumsatz vor, der als privat gekennzeichnet ist", async () => {
    const kennung = KENNUNGEN[0]!;
    await stand([gutschrift(kennung)], [lastschrift(kennung)]);
    await sql`update bank_accounts set purpose = 'privat' where iban = 'DE12120300001234567890'`;
    await sql`insert into bank_private_marks (transaction_id) values (${await lastschriftId(kennung)})`;
    expect((await detail(await id(`GUT${kennung}`))).direct).toBeNull();
  });
});
