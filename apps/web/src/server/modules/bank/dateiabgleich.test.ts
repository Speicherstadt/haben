import { type EbTransaction, enableBankingStatement, type ImportMovement, withDedupHashes } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { abrufNachVertrag } from "./vertrag-abruf.ts";

const tag = "2026-10-05";
const iban = "DE89370400440532013000";
const zahlung = (ref: string, name: string, zweck: string, gegenIban?: string): EbTransaction => ({
  entry_reference: ref,
  transaction_amount: { currency: "EUR", amount: "10.00" },
  credit_debit_indicator: "DBIT",
  status: "BOOK",
  booking_date: tag,
  creditor: { name },
  creditor_account: gegenIban ? { iban: gegenIban } : undefined,
  remittance_information: [zweck],
});

describe.skipIf(!testDatabaseUrl)("Abruf und Datei bei gleichem Tag und Betrag (#4419, Postgres)", () => {
  let sql: postgres.Sql;
  let bank: typeof import("./index.ts");
  let db: typeof import("../../db/index.ts").db;
  let storeBatch: typeof import("./import-batch.ts").storeBatch;
  let konto: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    ({ db } = await import("../../db/index.ts"));
    ({ storeBatch } = await import("./import-batch.ts"));
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  function abruf(transactions: EbTransaction[]) {
    const fenster = { dateFrom: "2026-10-01", dateTo: "2026-10-10", transactions, balances: [] };
    const fetchId = crypto.randomUUID();
    const { input } = abrufNachVertrag({
      ...fenster,
      identificationHash: "bankkonto",
      now: new Date("2026-10-10T12:00:00Z"),
      fetchId,
      statement: enableBankingStatement({ account: { uid: "u" }, ...fenster }),
      source: { filename: "Abruf", sha256: fetchId },
    });
    return db.transaction((tx) => storeBatch(tx, input, konto));
  }

  beforeEach(async () => {
    await leeren(sql)`truncate bank_accounts cascade`;
    const [row] = await sql`insert into bank_accounts (name, iban) values ('Konto', 'DE02120300000000202051') returning id`;
    konto = row!.id;
    await abruf([]);
  });

  function datei(name: string, purpose: string, counterpartyIban?: string) {
    const umsatz = { counterpartyName: name, counterpartyIban, purpose, index: 0, bookingDate: tag, amount: -1000, currency: "EUR" };
    return db.transaction((tx) =>
      bank.storeStatement(
        tx,
        { format: "dkb-csv", currency: "EUR", transactions: [umsatz], warnings: [] },
        { filename: "a.csv", sha256: "a" },
        konto,
        "trotzdem",
      ),
    );
  }

  const namen = async () => (await sql`select counterparty_name as name from bank_transactions order by name`).map((row) => row.name);

  it.each([
    ["vivid", "2026-10-01", 1],
    ["stripe", "2026-10-06", 1],
    ["stripe", "2026-10-01", 2],
  ] as const)("%s vergleicht nur die vorgesehenen Tage mit Dateien (Fenster ab %s)", async (provider, von, neue) => {
    await datei("Stromwerk Nord", "Abschlag");
    const { planRows } = await import("./import-batch-plan.ts");
    const zeilen = withDedupHashes(
      ["Bäcker", "Stromwerk"].map((counterpartyName, index) => ({
        bookingDate: tag,
        amount: -1000,
        currency: "EUR",
        counterpartyName,
        purpose: counterpartyName,
        index,
      })),
    );
    const frisch = new Map<string, ImportMovement>(
      zeilen.map((row) => [
        row.counterpartyName,
        {
          ...row,
          sourceEventId: row.counterpartyName,
          component: "main",
          kind: "payment",
          references: {},
        },
      ]),
    );
    const quelle = { provider, createdAt: new Date("2026-01-01"), cutoverDate: null };
    const plan = await db.transaction((tx) => planRows(tx, konto, quelle, zeilen, frisch, (row) => row.counterpartyName, von));
    expect(plan.insert.map((row) => row.counterpartyName)).toEqual(neue === 1 ? ["Bäcker"] : ["Bäcker", "Stromwerk"]);
  });

  it.each([true, false])("bei gleichem Inhalt bleibt die neue laufende Zahlung im Vergleich (neu zuerst: %s)", async (neuZuerst) => {
    const karte = (nr: number, name: string) => zahlung(`${tag}-${nr}`, name, "Kartenzahlung");
    expect((await abruf([karte(0, "Bäcker")])).added).toBe(1);
    await datei("Stromwerk Nord", "Umsatz über Karte");
    const fest = zahlung("FEST", "Stromwerk", "Rechnung 1");
    const karten = (neuVorne: boolean) => (neuVorne ? [karte(0, "Stromwerk Nord"), karte(1, "Bäcker")] : [karte(0, "Bäcker"), karte(1, "Stromwerk Nord")]);
    expect((await abruf([fest, ...karten(neuZuerst)])).added).toBe(1);
    expect((await abruf([...karten(!neuZuerst), fest])).added).toBe(0);
    expect(await namen()).toEqual(["Bäcker", "Stromwerk", "Stromwerk Nord"]);
  });

  it.each([true, false])("ein schon an fester Referenz erkanntes Vorkommen nimmt keine laufende aus dem Vergleich (%s)", async (festeZuerst) => {
    const bekannt = zahlung("FESTALT", "Bäcker", "Kartenzahlung");
    expect((await abruf([bekannt])).added).toBe(1);
    await datei("Stromwerk Nord", "Umsatz über Karte");
    const fest = zahlung("FEST", "Stromwerk", "Rechnung 1");
    const neu = zahlung(`${tag}-0`, "Stromwerk Nord", "Kartenzahlung");
    const umsaetze = festeZuerst ? [fest, bekannt, neu] : [neu, bekannt, fest];
    expect((await abruf(umsaetze)).added).toBe(1);
    expect((await abruf(umsaetze.toReversed())).added).toBe(0);
    expect(await namen()).toEqual(["Bäcker", "Stromwerk", "Stromwerk Nord"]);
  });

  it.each([true, false])("bekannte laufende Zahlung hält keine freie Dateizeile für eine neue feste Zahlung zurück (%s)", async (festeZuerst) => {
    const laufend = zahlung(`${tag}-0`, "Stromwerk Nord GmbH", "Rechnung 1", iban);
    expect((await abruf([laufend])).added).toBe(1);
    await datei("Stromwerk Nord GmbH", "Rechnung 2", iban);
    const fest = zahlung("FEST", "Stromwerk Nord", "Rechnung Nr. 2", iban);
    const umsaetze = festeZuerst ? [fest, laufend] : [laufend, fest];
    expect((await abruf(umsaetze)).added).toBe(0);
    expect((await abruf(umsaetze.toReversed())).added).toBe(0);
    expect((await sql`select purpose from bank_transactions order by purpose`).map((row) => row.purpose)).toEqual(["Rechnung 1", "Rechnung 2"]);
  });

  it.each([true, false])("verbindet bei gemischten Referenzen die passende Rechnung (feste zuerst: %s)", async (festeZuerst) => {
    await datei("Stromwerk", "Rechnung 2", iban);
    const fest = zahlung("ID-1", "Stromwerk", "Rechnung 1", iban);
    const laufend = zahlung(`${tag}-0`, "Stromwerk", "Rechnung 2", iban);
    const umsaetze = festeZuerst ? [fest, laufend] : [laufend, fest];
    expect((await abruf(umsaetze)).added).toBe(1);
    expect((await abruf(umsaetze)).added).toBe(0);
    expect((await sql`select purpose from bank_transactions order by purpose`).map((row) => row.purpose)).toEqual(["Rechnung 1", "Rechnung 2"]);
  });

  it("bei gemischten Referenzen bekommt die Übereinstimmung im Namen Vorrang", async () => {
    await datei("STROMWERK NORD GMBH", "Abschlag");
    const karte = zahlung("FEST", "", "Kartenzahlung Bäcker");
    const strom = zahlung(`${tag}-1`, "Stromwerk Nord", "Strom Oktober");
    expect((await abruf([karte, strom])).added).toBe(1);
    expect(await namen()).toEqual(["", "STROMWERK NORD GMBH"]);
  });

  for (const art of ["feste", "laufende"]) {
    const ref = (nr: number) => (art === "feste" ? `ID-${nr}` : `${tag}-${nr}`);
    it.each([
      ["Bäcker GmbH", false],
      ["Bäcker GmbH", true],
      ["Bäcker Nord GmbH", false],
      ["Bäcker Nord GmbH", true],
    ] as const)(`${art} Referenz, %s zuerst, Stromwerk im Abruf: %s`, async (name, beide) => {
      await datei("STROMWERK NORD GMBH", "Abschlag");
      const baecker = zahlung(ref(0), name, "Kartenzahlung");
      const strom = zahlung(ref(1), "Stromwerk Nord", "Strom Oktober");
      const ergebnis = await abruf(beide ? [baecker, strom] : [baecker]);
      expect(ergebnis.added).toBe(1);
      expect(ergebnis.warnings).toHaveLength(beide ? 1 : 0);
      expect(await namen()).toEqual([name, "STROMWERK NORD GMBH"]);
      expect((await abruf([baecker, strom])).added).toBe(0);
      expect(await namen()).toEqual([name, "STROMWERK NORD GMBH"]);
    });

    it.each([
      ["Abschlag", "Kartenzahlung Bäcker Nord"],
      ["Abschlag Stromwerk Nord", "Kartenzahlung"],
    ])(`${art} Referenz, gemeinsamer Namenszusatz im Zweck „%s“ bzw. „%s“ genügt nicht`, async (auszug, zweck) => {
      await datei("Stromwerk Nord", auszug);
      const baecker = zahlung(ref(0), "Bäcker Nord", zweck);
      await abruf([baecker]);
      await abruf([baecker]);
      expect(await namen()).toEqual(["Bäcker Nord", "Stromwerk Nord"]);
    });

    it(`${art} Referenz, gleicher Name ohne Rechtsform und verschiedene Rechnungen`, async () => {
      await datei("STROMWERK NORD GMBH", "Rechnung 2");
      const erste = zahlung(ref(0), "Stromwerk Nord", "Rechnung 1");
      const zweite = zahlung(ref(1), "Stromwerk Nord", "Rechnung 2");
      expect((await abruf([erste, zweite])).added).toBe(1);
      const zwecke = await sql`select purpose from bank_transactions order by purpose`;
      expect(zwecke.map((row) => row.purpose)).toEqual(["Rechnung 1", "Rechnung 2"]);
    });

    it(`${art} Referenz, verschiedene Namen trotz leerer IBAN und leerem Zweck`, async () => {
      await datei("Stromwerk", "");
      const baecker = zahlung(ref(0), "Bäcker", "");
      expect((await abruf([baecker])).added).toBe(1);
      expect((await abruf([baecker])).added).toBe(0);
      expect(await namen()).toEqual(["Bäcker", "Stromwerk"]);
    });

    it(`${art} Referenz, verschiedene IBANs trotz gleichem Namen und Zweck`, async () => {
      await datei("Stromwerk", "Abschlag", iban);
      expect((await abruf([zahlung(ref(0), "Stromwerk", "Abschlag", "DE12500105170648489890")])).added).toBe(1);
    });

    it(`${art} Referenz ohne Angaben zur Gegenseite verbindet weiter nach Tag und Betrag`, async () => {
      await datei("", "");
      expect((await abruf([zahlung(ref(0), "", "Umsatz")])).added).toBe(0);
    });
  }
});
