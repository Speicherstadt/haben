import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { amazonReport } from "./test-amazon-report.ts";
import { testfirma, testkunde, testrechnung } from "../auswertungen/test-automatik.ts";

/*
 * Eindeutige Zahlungseingänge ohne Klick am Konto eines Zahlungsdienstleisters (#3714): dieselbe Einstellung wie am
 * Bankkonto, aus, solange niemand sie einschaltet. Gebucht wird brutto wie „Rechnung … bestätigen“, die Gebühr bleibt offen.
 */

const BESTELLUNG = "4000123456";

/** Konten je Kontenrahmen: Verrechnungskonto des ersten Dienstleisters, Umsatzsteuer 19 % */
const VERRECHNUNG = { SKR03: "1361", SKR04: "1461" } as const;

/** Zeile des englischen Aktivitätenexports von PayPal */
interface Zeile {
  tag?: string;
  name?: string;
  art?: string;
  brutto?: string;
  gebuehr?: string;
  kennung?: string;
  betreff?: string;
}

const paypalCsv = (zeilen: Zeile[]) => {
  const rows = zeilen.map(
    ({
      tag = "2026-10-06",
      name = "Erika Beispiel",
      art = "Express Checkout payment",
      brutto = "595.00",
      gebuehr = "0.00",
      kennung = "9XY12345AB678901C",
      betreff = "",
    }) =>
      [tag, "10:00:00", "CEST", name, art, "Completed", "EUR", brutto, gebuehr, (Number(brutto) + Number(gebuehr)).toFixed(2), kennung, betreff]
        .map((feld) => `"${feld}"`)
        .join(","),
  );
  const kopf = '"Date","Time","TimeZone","Name","Type","Status","Currency","Gross","Fee","Net","Transaction ID","Subject"';
  return { bytes: new TextEncoder().encode([kopf, ...rows].join("\n")), filename: "paypal.csv" };
};

describe.skipIf(!testDatabaseUrl)("Eindeutige Zahlungseingänge am Zahlungsdienstleister automatisch zuordnen (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let auto: typeof import("./auto-zuordnung.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    auto = await import("./auto-zuordnung.ts");
    invoices = await import("../rechnungen/index.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(...art: [kontenrahmen?: "SKR03" | "SKR04", versteuerung?: "ist" | "soll"]) {
    await leeren(sql)`truncate import_movements, import_batches, import_sources, bank_transactions, bank_imports, bank_accounts cascade`;
    await testfirma(sql, ...art);
    return testkunde();
  }

  async function konto(ein = true, daten: Parameters<typeof bank.createProviderAccount>[1] = { name: "PayPal", provider: "paypal" }) {
    const { id, name } = await bank.createProviderAccount(actor, daten);
    if (ein) await bank.updateAccount(actor, { id, name, autoAllocationEnabled: true });
    return id;
  }

  const importieren = (kontoId: string, zeilen: Zeile[]) => bank.importStatement(actor, paypalCsv(zeilen), kontoId);
  const gebucht = () => sql<{ amount: number; invoice_id: string | null }[]>`select amount, invoice_id from allocations order by created_at`;
  const salden = async () =>
    Object.fromEntries(
      (await sql`select account, sum(debit - credit)::int as saldo from journal_lines group by account having sum(debit - credit) <> 0 order by 1`).map((r) => [
        r.account,
        r.saldo,
      ]),
    );
  /** Was die Bankliste zu den Eingängen eines Kontos zum Bestätigen anbietet */
  async function vorschlaege(kontoId: string) {
    const { mitHinweisen } = await import("./umsatzauswahl.ts");
    const own = await bank.ownAccounts();
    const rows = await mitHinweisen(await bank.listTransactions(kontoId, "offen", ""), await bank.openItems(), own, own);
    return rows.filter((zeile) => zeile.amount > 0).map((zeile) => zeile.bestaetigung?.text ?? null);
  }

  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    for (const versteuerung of ["ist", "soll"] as const) {
      it(`${kontenrahmen}, ${versteuerung}: bucht die Kundenzahlung nach dem Import brutto wie das Bestätigen von Hand, die Gebühr bleibt offen`, async () => {
        const zeile = { gebuehr: "-15.00", betreff: `Bestellung ${BESTELLUNG}` };
        // Vergleich: dieselbe Zahlung von Hand bestätigt
        await testrechnung(await firma(kontenrahmen, versteuerung), { bestellnummer: BESTELLUNG });
        await importieren(await konto(false), [zeile]);
        expect(await gebucht()).toEqual([]);
        const [offen] = await sql<{ id: string }[]>`select id from bank_transactions where amount > 0`;
        const { bestaetigeVorschlaege } = await import("./bestaetigen.ts");
        await bestaetigeVorschlaege(actor, [offen!.id]);
        const erwartet = await salden();
        expect(erwartet[VERRECHNUNG[kontenrahmen]]).toBe(595_00);

        const r = await testrechnung(await firma(kontenrahmen, versteuerung), { bestellnummer: BESTELLUNG });
        const kontoId = await konto();
        await importieren(kontoId, [zeile]);
        expect(await gebucht()).toEqual([{ amount: 595_00, invoice_id: r.id }]);
        expect(await salden()).toEqual(erwartet);
        const offene = await bank.listTransactions(kontoId, "offen", "");
        expect(offene.map((u) => [u.type, u.open])).toEqual([["Gebühr", -15_00]]);
      });
    }
  }

  it("ohne die Einstellung bleibt die Zahlung ein Vorschlag, auch im Lauf", async () => {
    const r = await testrechnung(await firma(), { bestellnummer: BESTELLUNG });
    const kontoId = await konto(false);
    await importieren(kontoId, [{ betreff: `Bestellung ${BESTELLUNG}` }]);
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
    expect(await vorschlaege(kontoId)).toEqual([`Rechnung ${r.number}`]);
  });

  it("die vollständige Rechnungsnummer reicht wie am Bankkonto", async () => {
    const r = await testrechnung(await firma());
    await importieren(await konto(), [{ betreff: `Rechnung ${r.number}` }]);
    expect(await gebucht()).toEqual([{ amount: 595_00, invoice_id: r.id }]);
  });

  it.each<[string, Zeile[]]>([
    ["abweichender Betrag", [{ brutto: "594.00", betreff: `Bestellung ${BESTELLUNG}` }]],
    ["nur Name und E-Mail", [{ name: "Nordwerk Software GmbH", betreff: "buchhaltung@nordwerk.example" }]],
    ["Bestellnummer nur als Teil einer längeren", [{ betreff: `Bestellung ${BESTELLUNG}7` }]],
    ["Erstattung", [{ art: "Payment refund", brutto: "-595.00", betreff: `Bestellung ${BESTELLUNG}` }]],
    ["zurückgenommene Rückbuchung", [{ art: "Chargeback reversal", betreff: `Bestellung ${BESTELLUNG}` }]],
    ["Rückbuchung", [{ art: "Payment reversal", brutto: "-595.00", betreff: `Bestellung ${BESTELLUNG}` }]],
    ["Auszahlung", [{ art: "General withdrawal - bank account", name: "PayPal", brutto: "-595.00", betreff: `Bestellung ${BESTELLUNG}` }]],
    ["Einzahlung vom Bankkonto", [{ art: "Bank deposit to PP account", name: "PayPal", betreff: `Bestellung ${BESTELLUNG}` }]],
  ])("bucht nicht: %s", async (_fall, zeilen) => {
    await testrechnung(await firma(), { bestellnummer: BESTELLUNG });
    expect((await importieren(await konto(), zeilen)).added).toBe(1);
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
    expect(await gebucht()).toEqual([]);
  });

  it("bucht nicht, wenn zwei offene Rechnungen passen", async () => {
    const kunde = await firma();
    await testrechnung(kunde, { bestellnummer: BESTELLUNG });
    await testrechnung(kunde, { bestellnummer: BESTELLUNG });
    await importieren(await konto(), [{ betreff: `Bestellung ${BESTELLUNG}` }]);
    expect(await gebucht()).toEqual([]);
  });

  it("eine doppelte Zahlung trifft nicht die nächste Rechnung derselben Rahmenbestellung; sie bleibt ein Vorschlag", async () => {
    const kunde = await firma();
    const januar = await testrechnung(kunde, { bestellnummer: BESTELLUNG });
    const kontoId = await konto();
    await importieren(kontoId, [
      { betreff: `Bestellung ${BESTELLUNG}` },
      { tag: "2026-10-07", kennung: "9XY12345AB678902D", betreff: `Bestellung ${BESTELLUNG}` },
    ]);
    expect(await gebucht()).toEqual([{ amount: 595_00, invoice_id: januar.id }]);
    const februar = await testrechnung(kunde, { bestellnummer: BESTELLUNG });
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
    expect(await vorschlaege(kontoId)).toEqual([`Rechnung ${februar.number}`]);
  });

  it("eine stornierte Rechnung mit derselben Bestellnummer stört die neu ausgestellte nicht", async () => {
    const kunde = await firma();
    const alt = await testrechnung(kunde, { bestellnummer: BESTELLUNG });
    await invoices.cancelInvoice(actor, alt.id, "2026-09-26");
    const neu = await testrechnung(kunde, { bestellnummer: BESTELLUNG });
    await importieren(await konto(), [{ betreff: `Bestellung ${BESTELLUNG}` }]);
    expect(await gebucht()).toEqual([{ amount: 595_00, invoice_id: neu.id }]);
  });

  it("bucht einen mit dem Monatskurs umgerechneten Amazon-Verkauf aus GBP nicht, auch wenn er die Rechnung genau trifft", async () => {
    const r = await testrechnung(await firma(), { bestellnummer: "202-0000000-0000002", netto: 10_000 });
    const stammdaten = await import("../stammdaten/index.ts");
    // Kurs 1: Der umgerechnete Betrag trifft die Rechnung, wie es sonst nur ein Zufall der Kurse täte
    await stammdaten.storeExchangeRates(actor, [{ currency: "GBP", month: "2026-11", rate: "1.0000" }], "manuell");
    const uk = await konto(true, { name: "Amazon UK", provider: "amazon", marketplace: "Amazon.co.uk" });
    const bytes = amazonReport({ marketplace: "Amazon.co.uk", currency: "GBP", order: "202-0000000-0000002" });
    await bank.importStatement(actor, { bytes, filename: "uk.txt" }, uk);
    expect(await gebucht()).toEqual([]);
    expect(await vorschlaege(uk)).toEqual([`Rechnung ${r.number}`]);
  });

  it("steht als automatisch da, lässt sich aufheben und wird danach nicht wieder gebucht", async () => {
    await testrechnung(await firma(), { bestellnummer: BESTELLUNG });
    const kontoId = await konto();
    await importieren(kontoId, [{ betreff: `Bestellung ${BESTELLUNG}` }]);
    const [zuordnung] = await sql<{ id: string; transaction_id: string }[]>`select id, transaction_id from allocations`;
    expect((await bank.listTransactions(kontoId, "alle", "")).map((u) => u.automatisch)).toEqual([true]);
    await bank.reverseAllocation(actor, zuordnung!.id);
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
    expect((await bank.listTransactions(kontoId, "offen", "")).map((u) => u.id)).toEqual([zuordnung!.transaction_id]);
  });

  it("meldet die bezahlte Rechnung an Webhooks", async () => {
    const r = await testrechnung(await firma(), { bestellnummer: BESTELLUNG });
    await leeren(sql)`truncate webhook_deliveries, webhooks, webhook_bezahlt, mcp_tokens cascade`;
    await sql`update company set mcp_enabled = true`;
    const webhooks = await import("../webhooks/index.ts");
    await webhooks.createWebhook(actor, { url: "http://127.0.0.1:1/haben", events: ["rechnung.bezahlt"] });
    await importieren(await konto(), [{ betreff: `Bestellung ${BESTELLUNG}` }]);
    expect(await invoices.bezahltMelden()).toBe(1);
    expect((await sql`select type, object_id from webhook_deliveries`).map((z) => [z.type, z.object_id])).toEqual([["rechnung.bezahlt", r.id]]);
  });

  it("eine Lieferung aus einer externen Quelle der REST-API bleibt ein Vorschlag", async () => {
    const r = await testrechnung(await firma(), { bestellnummer: BESTELLUNG });
    const kontoId = await konto();
    await bank.addExternalSource(actor, { accountId: kontoId, provider: "eigener-shop", externalAccountId: "shop-1", cutoverDate: "2026-10-02" });
    const ergebnis = await bank.importExternalBatch(actor, {
      contractVersion: 1,
      provider: "eigener-shop",
      externalAccountId: "shop-1",
      idempotencyKey: "lieferung-1",
      fetchedAt: "2026-10-07T08:00:00+02:00",
      coverage: { from: "2026-10-02", to: "2026-10-06" },
      part: { fetchId: "lieferung-1", index: 0, last: true },
      movements: [
        {
          sourceEventId: "E-1",
          component: "main",
          kind: "payment",
          bookingDate: "2026-10-06",
          amount: 595_00,
          currency: "EUR",
          counterpartyName: "Erika Beispiel",
          purpose: `Bestellung ${BESTELLUNG}`,
        },
      ],
    });
    expect(ergebnis).toMatchObject({ status: "ok", result: { added: 1 } });
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
    expect(await vorschlaege(kontoId)).toEqual([`Rechnung ${r.number}`]);
  });

  it("bucht nicht in einen Monat mit gesendeter Voranmeldung und nicht am stillgelegten Konto", async () => {
    await testrechnung(await firma(), { bestellnummer: BESTELLUNG });
    const kontoId = await konto(false);
    await importieren(kontoId, [{ betreff: `Bestellung ${BESTELLUNG}` }]);
    await sql`update bank_accounts set auto_allocation_enabled = true, closed_on = '2026-10-31' where id = ${kontoId}`;
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [] });
    await sql`update bank_accounts set closed_on = null where id = ${kontoId}`;
    await sql`insert into vat_returns (year, month, status, kz81, kz86, kz66, kz83, sent_at) values (2026, 10, 'sent', 0, 0, 0, 0, now())`;
    expect(await auto.automatischZuordnen()).toEqual({ gebucht: 0, fehler: [expect.stringContaining("Zeitraum ist schon gemeldet")] });
  });
});
