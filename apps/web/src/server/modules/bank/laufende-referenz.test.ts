import { type EbTransaction, enableBankingStatement, entryReferenceOf, withDedupHashes } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { testfirma } from "../auswertungen/test-automatik.ts";
import type { BankError } from "./bank-error.ts";
import { abrufNachVertrag } from "./vertrag-abruf.ts";

/*
 * Bankreferenz aus Tag und laufender Nummer: Kommt am selben Tag eine Zahlung dazu, rücken die Nummern
 * weiter. Haben erkennt solche Umsätze am Inhalt. Jeder Test nimmt ein eigenes Konto.
 */

const TAG = "2026-10-29";
const zahlung = (nummer: number, amount: string, name: string, over: Partial<EbTransaction> = {}): EbTransaction => ({
  entry_reference: `${TAG}-${nummer}`,
  transaction_amount: { currency: "EUR", amount },
  credit_debit_indicator: "DBIT",
  status: "BOOK",
  booking_date: TAG,
  creditor: { name },
  creditor_account: { iban: "DE89370400440532013000" },
  remittance_information: [`Rechnung ${name}`],
  ...over,
});
/** Gültige deutsche IBAN mit Prüfziffer (ISO 13616) */
function iban(konto: number): string {
  const bban = `50010517${String(konto).padStart(10, "0")}`;
  const rest = [...`${bban}131400`].reduce((r, d) => (r * 10 + Number(d)) % 97, 0);
  return `DE${String(98 - rest).padStart(2, "0")}${bban}`;
}
/** Anderer Empfänger, gleicher Betrag wie `lastschrift` */
const andere = (nummer: number) => zahlung(nummer, "89.00", "Hosting AG", { creditor_account: { iban: iban(900) } });
const karte = (nummer: number, name: string) => zahlung(nummer, "5.00", name, { creditor_account: undefined, remittance_information: [] });
const lastschrift = (nummer: number) => zahlung(nummer, "89.00", "Domains GmbH");
const eingang = (nummer: number) => zahlung(nummer, "20.00", "Kunde", { credit_debit_indicator: "CRDT", debtor: { name: "Kunde" } });

describe.skipIf(!testDatabaseUrl)("Bankreferenz aus Tag und laufender Nummer (Postgres)", () => {
  let importBatch: typeof import("./import-batch.ts");
  let konflikt: typeof import("./import-konflikt.ts");
  let db: typeof import("../../db/index.ts").db;
  let sql: postgres.Sql;
  let nr = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    importBatch = await import("./import-batch.ts");
    konflikt = await import("./import-konflikt.ts");
    ({ db } = await import("../../db/index.ts"));
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function neuesKonto() {
    const [konto] = await sql<{ id: string }[]>`insert into bank_accounts (name, iban) values (${`Konto ${++nr}`}, ${iban(nr)}) returning id`;
    return { id: konto!.id, hash: `hash-laufend-${nr}` };
  }
  type Konto = Awaited<ReturnType<typeof neuesKonto>>;

  function abruf(konto: Konto, transactions: EbTransaction[]) {
    const fenster = { transactions, balances: [], dateFrom: "2026-10-22", dateTo: "2026-10-31" };
    const fetchId = `laufend-${++nr}`;
    return abrufNachVertrag({
      identificationHash: konto.hash,
      ...fenster,
      now: new Date("2026-10-31T12:00:00Z"),
      fetchId,
      statement: enableBankingStatement({ account: { uid: "u" }, ...fenster }),
      source: { filename: `Abruf ${fetchId}`, sha256: fetchId },
    });
  }

  /** Wie vor der Änderung: Die laufende Nummer gilt als feste Kennung */
  function abrufFrueher(konto: Konto, transactions: EbTransaction[]) {
    const { fallbackEvents: _, ...input } = abruf(konto, transactions).input;
    const movements = input.batch.movements.map((m) => ({ ...m, sourceEventId: m.references!.providerReference! }));
    return { ...input, batch: { ...input.batch, movements }, eventOf: entryReferenceOf(transactions) };
  }

  type Lieferung = ReturnType<typeof abruf>["input"];
  const speichere = (konto: Konto, input: Lieferung) => db.transaction((t) => importBatch.storeBatch(t, input, konto.id));
  const betraege = async (konto: Konto) =>
    (await sql<{ amount: number }[]>`select amount from bank_transactions where bank_account_id = ${konto.id} order by amount`).map((u) => u.amount);

  /** Stand mit offenem Konflikt, wie ihn die frühere Fassung hinterließ */
  async function mitKonflikt(erste = lastschrift) {
    const konto = await neuesKonto();
    await speichere(konto, abrufFrueher(konto, [erste(0)]));
    const zweiter = abrufFrueher(konto, [eingang(0), erste(1)]);
    const fehler = await speichere(konto, zweiter).then(
      () => null,
      (e: BankError) => e,
    );
    expect(fehler?.message).toContain("Konflikt mit schon übernommenen Umsätzen");
    await db.transaction((t) => konflikt.recordRefusedBatch(t, konto.id, zweiter, fehler!));
    const [offen] = await sql<{ id: string }[]>`select c.id from import_conflicts c join import_movements m on m.id = c.movement_id
      join import_sources s on s.id = m.source_id where s.bank_account_id = ${konto.id}`;
    return { konto, konfliktId: offen!.id };
  }

  it("legt nur die neue Zahlung an, wenn die Nummern am selben Tag weiterrücken", async () => {
    const konto = await neuesKonto();
    expect((await speichere(konto, abruf(konto, [lastschrift(0)]).input)).added).toBe(1);
    expect((await speichere(konto, abruf(konto, [eingang(0), lastschrift(1)]).input)).added).toBe(1);
    expect((await speichere(konto, abruf(konto, [zahlung(0, "7.00", "Dritte"), eingang(1), lastschrift(2)]).input)).added).toBe(1);
    expect((await speichere(konto, abruf(konto, [zahlung(0, "7.00", "Dritte"), eingang(1), lastschrift(2)]).input)).added).toBe(0);
    expect(await betraege(konto)).toEqual([-8900, -700, 2000]);
  });

  it("behält zwei gleiche Zahlungen am selben Tag, auch wenn die zweite erst später kommt, ohne Dublettenverdacht", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, [lastschrift(0)]).input);
    expect((await speichere(konto, abruf(konto, [lastschrift(0), lastschrift(1)]).input)).added).toBe(1);
    expect((await speichere(konto, abruf(konto, [eingang(0), lastschrift(1), lastschrift(2)]).input)).added).toBe(1);
    expect(await betraege(konto)).toEqual([-8900, -8900, 2000]);
    expect(
      await sql`select r.id from bank_duplicate_reviews r join bank_transactions t on t.id = r.transaction_id where t.bank_account_id = ${konto.id}`,
    ).toEqual([]);
  });

  it("erkennt Umsätze wieder, die noch unter ihrer laufenden Nummer gespeichert sind", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abrufFrueher(konto, [lastschrift(0)]));
    expect((await speichere(konto, abruf(konto, [eingang(0), lastschrift(1)]).input)).added).toBe(1);
    expect(await betraege(konto)).toEqual([-8900, 2000]);
  });

  it("zeigt einen offenen Konflikt aus einer laufenden Nummer nicht mehr; der nächste Abruf holt die neue Zahlung", async () => {
    const { konto, konfliktId } = await mitKonflikt();
    expect((await konflikt.openConflicts()).filter((k) => k.id === konfliktId)).toEqual([]);
    expect((await speichere(konto, abruf(konto, [eingang(0), lastschrift(1)]).input)).added).toBe(1);
    expect(await betraege(konto)).toEqual([-8900, 2000]);
  });

  it.each(["keep", "add"] as const)("hat nach einer schon getroffenen Entscheidung (%s) beide Zahlungen genau einmal", async (decision) => {
    const { konto, konfliktId } = await mitKonflikt();
    await konflikt.resolveConflict("test", { conflictId: konfliktId, decision });
    await speichere(konto, abruf(konto, [eingang(0), lastschrift(1)]).input);
    expect(await betraege(konto)).toEqual([-8900, 2000]);
  });

  /** Umsatz aus einer Datei, die nach der Bindung importiert wurde, mit anders geschriebenem Verwendungszweck */
  async function ausDatei(konto: Konto, amount: number, over: { name?: string; purpose?: string; iban?: string; hash?: string } = {}) {
    const { name = "Domains GmbH", purpose = "Anders geschrieben" } = over;
    const [datei] = await sql<{ id: string }[]>`insert into bank_imports (bank_account_id, filename, format, sha256, added, skipped)
      values (${konto.id}, 'auszug.csv', 'dkb-csv', ${`datei-${++nr}`}, 1, 0) returning id`;
    const [umsatz] = await sql<{ id: string }[]>`insert into bank_transactions
      (bank_account_id, import_id, booking_date, amount, currency, counterparty_name, purpose, counterparty_iban, dedup_hash)
      values (${konto.id}, ${datei!.id}, ${TAG}, ${amount}, 'EUR', ${name}, ${purpose}, ${over.iban ?? null}, ${over.hash ?? `datei-${nr}`}) returning id`;
    return umsatz!.id;
  }

  it("legt einen Umsatz nicht noch einmal an, den eine Datei am selben Tag mit demselben Betrag schon hat", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await ausDatei(konto, -8900);
    expect((await speichere(konto, abruf(konto, [lastschrift(0)]).input)).added).toBe(0);
    expect((await speichere(konto, abruf(konto, [eingang(0), lastschrift(1)]).input)).added).toBe(1);
    // Eine zweite Zahlung über denselben Betrag steht nicht in der Datei
    expect((await speichere(konto, abruf(konto, [eingang(0), lastschrift(1), lastschrift(2)]).input)).added).toBe(1);
    expect(await betraege(konto)).toEqual([-8900, -8900, 2000]);
  });

  it("erkennt auch einen Dateiumsatz wieder, der früher mit einer laufenden Nummer verbunden wurde", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await ausDatei(konto, -8900);
    expect((await speichere(konto, abrufFrueher(konto, [lastschrift(0)]))).added).toBe(0);
    expect((await speichere(konto, abruf(konto, [eingang(0), lastschrift(1)]).input)).added).toBe(1);
    expect(await betraege(konto)).toEqual([-8900, 2000]);
  });

  const namen = async (konto: Konto) =>
    (
      await sql<{ u: string }[]>`select t.counterparty_name || ' ' || i.format as u from bank_transactions t
        join bank_imports i on i.id = t.import_id where t.bank_account_id = ${konto.id} order by 1`
    ).map(({ u }) => u);

  it.each([
    ["am Inhalt", abruf],
    ["noch unter einer laufenden Nummer", (konto: Konto, t: EbTransaction[]) => ({ input: abrufFrueher(konto, t) })],
  ])("nimmt einer verbundenen Zahlung (%s) den Dateiumsatz nicht für eine andere über denselben Betrag weg", async (_, ersterAbruf) => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await ausDatei(konto, -8900);
    await speichere(konto, ersterAbruf(konto, [lastschrift(0)]).input);
    expect((await speichere(konto, abruf(konto, [andere(0), lastschrift(1)]).input)).added).toBe(1);
    expect((await speichere(konto, abruf(konto, [andere(0), lastschrift(1)]).input)).added).toBe(0);
    expect(await namen(konto)).toEqual(["Domains GmbH dkb-csv", "Hosting AG enablebanking"]);
  });

  it.each([
    ["an der IBAN", { name: "Anders", iban: "DE89370400440532013000" }],
    ["am Namen", { name: "DOMAINS GmbH" }],
  ])("verbindet schon beim ersten Abruf die richtige von zwei Zahlungen über denselben Betrag (%s)", async (_, datei) => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await ausDatei(konto, -8900, datei);
    await speichere(konto, abruf(konto, [andere(0), lastschrift(1)]).input);
    expect(await namen(konto)).toEqual([`${datei.name} dkb-csv`, "Hosting AG enablebanking"]);
  });

  it("verbindet am Namen auch, wenn nur die Datei eine IBAN nennt", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await ausDatei(konto, -500, { name: "Bäcker", iban: "DE89370400440532013000" });
    await speichere(konto, abruf(konto, [karte(0, "Kiosk"), karte(1, "Bäcker")]).input);
    expect(await namen(konto)).toEqual(["Bäcker dkb-csv", "Kiosk enablebanking"]);
  });

  it("verbindet von zwei Zahlungen an dieselbe IBAN die mit dem Verwendungszweck aus der Datei", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await ausDatei(konto, -8900, { iban: "DE89370400440532013000", purpose: "RECHNUNG  2" });
    const rechnung = (nummer: number, zweck: string) => ({ ...lastschrift(nummer), remittance_information: [zweck] });
    await speichere(konto, abruf(konto, [rechnung(0, "Rechnung 1"), rechnung(1, "Rechnung 2")]).input);
    const zwecke = await sql`select purpose from bank_transactions where bank_account_id = ${konto.id} order by 1`;
    expect(zwecke.map(({ purpose }) => purpose).sort()).toEqual(["RECHNUNG  2", "Rechnung 1"]);
  });

  it("legt von zwei gleichen Zahlungen die eine, die nicht in der Datei steht, nur einmal an", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await ausDatei(konto, -8900);
    const zwei = [lastschrift(0), lastschrift(1)];
    expect((await speichere(konto, abruf(konto, zwei).input)).added).toBe(1);
    expect((await speichere(konto, abruf(konto, zwei).input)).added).toBe(0);
    // Eine dritte kommt dazu, danach steht auch eine zweite Datei da
    const drei = [...zwei, lastschrift(2)];
    expect((await speichere(konto, abruf(konto, drei).input)).added).toBe(1);
    await ausDatei(konto, -8900);
    expect((await speichere(konto, abruf(konto, drei).input)).added).toBe(0);
    expect((await speichere(konto, abruf(konto, [...drei, lastschrift(3)]).input)).added).toBe(0);
    expect((await speichere(konto, abruf(konto, [...drei, lastschrift(3)]).input)).added).toBe(0);
  });

  it("legt nach der Umstellung nichts neu an, wenn von zwei gleichen Zahlungen eine unter ihrer Nummer mit der Datei verbunden war", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await ausDatei(konto, -8900);
    const zwei = [lastschrift(0), lastschrift(1)];
    await speichere(konto, abrufFrueher(konto, zwei));
    for (const _ of [1, 2]) expect((await speichere(konto, abruf(konto, zwei).input)).added).toBe(0);
    expect((await speichere(konto, abruf(konto, [...zwei, lastschrift(2)]).input)).added).toBe(1);
    expect((await speichere(konto, abruf(konto, [...zwei, lastschrift(2)]).input)).added).toBe(0);
  });

  it("findet einen gespeicherten Umsatz auch, wenn gleiche Zahlungen davor inzwischen mit Dateien verbunden sind", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    const zweck = (nummer: number) => ({ ...karte(nummer, "Kiosk"), remittance_information: ["Karte"] });
    await ausDatei(konto, -500, { name: "Kiosk" });
    await speichere(konto, abrufFrueher(konto, [karte(0, "Kiosk"), karte(1, "Bäcker")]));
    await ausDatei(konto, -500, { name: "Kiosk" });
    await speichere(konto, abruf(konto, [zweck(0), karte(1, "Kiosk"), karte(2, "Bäcker")]).input);
    expect((await speichere(konto, abruf(konto, [zweck(0), karte(1, "Kiosk"), karte(2, "Bäcker")]).input)).added).toBe(0);
    expect(await namen(konto)).toEqual(["Bäcker enablebanking", "Kiosk dkb-csv", "Kiosk dkb-csv"]);
  });

  it("verbindet nie mit einem Dateiumsatz, der eine andere IBAN nennt", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await speichere(konto, abruf(konto, [lastschrift(0)]).input);
    await ausDatei(konto, -8900, { iban: "DE89370400440532013000" });
    expect((await speichere(konto, abruf(konto, [andere(0), lastschrift(1)]).input)).added).toBe(1);
  });

  it("wertet die Verbindung am Inhalt beim Dublettenverdacht nicht als Referenz der Bank", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    const umsatz = await ausDatei(konto, -500, { name: "Bäcker", purpose: "Karte 1" });
    await speichere(konto, abruf(konto, [karte(0, "Bäcker")]).input);
    const fest = { ...karte(0, "Bäcker"), entry_reference: "ABC-2", remittance_information: ["Karte 1"] };
    await speichere(konto, abruf(konto, [fest]).input);
    expect(await sql`select id from bank_duplicate_reviews where original_transaction_id = ${umsatz}`).toHaveLength(1);
  });

  it("verliert bei einem Dateiumsatz unter alter laufender Nummer keine neue Zahlung, wenn die Bank den Namen ändert", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await ausDatei(konto, -8900, { iban: "DE89370400440532013000" });
    await speichere(konto, abrufFrueher(konto, [lastschrift(0)]));
    const umbenannt = { ...lastschrift(1), creditor: { name: "Domains Holding" } };
    for (const _ of [1, 2]) await speichere(konto, abruf(konto, [andere(0), umbenannt]).input);
    expect(await namen(konto)).toEqual(["Domains GmbH dkb-csv", "Hosting AG enablebanking"]);
  });

  it("erkennt eine unter alter laufender Nummer verbundene Zahlung am Prüfwert ihrer Lieferung", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await ausDatei(konto, -8900, { name: "DOMAINS", purpose: "anders geschrieben" });
    await speichere(konto, abrufFrueher(konto, [lastschrift(0)]));
    const zweite = { ...lastschrift(0), remittance_information: ["Rechnung 2"] };
    for (const added of [1, 0]) expect((await speichere(konto, abruf(konto, [zweite, lastschrift(1)]).input)).added).toBe(added);
    const zwecke = await sql`select purpose from bank_transactions where bank_account_id = ${konto.id}`;
    expect(zwecke.map(({ purpose }) => purpose).sort()).toEqual(["Rechnung 2", "anders geschrieben"]);
  });

  it.each([
    ["laufende", {}],
    ["feste", { entry_reference: "FEST-1" }],
  ])("legt neben einer gleichen Zahlung ohne Referenz die aus der Datei nicht noch einmal an (%s Referenz)", async (_, referenz) => {
    const konto = await neuesKonto();
    const ohne = { ...lastschrift(0), entry_reference: undefined };
    await speichere(konto, abruf(konto, [ohne]).input);
    await ausDatei(konto, -8900);
    await speichere(konto, abruf(konto, [{ ...lastschrift(0), ...referenz }, ohne]).input);
    expect(await namen(konto)).toEqual(["Domains GmbH dkb-csv", "Domains GmbH enablebanking"]);
  });

  it("behält neben einer Zahlung mit fester Referenz eine gleiche mit laufender Nummer", async () => {
    const konto = await neuesKonto();
    const fest = { ...lastschrift(0), entry_reference: "FEST-1" };
    await speichere(konto, abruf(konto, [fest]).input);
    expect((await speichere(konto, abruf(konto, [fest, lastschrift(0)]).input)).added).toBe(1);
  });

  it("bleibt auch mit vielen alten Verbindungen unter laufender Nummer schnell", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    const [datei] = await sql<{ id: string }[]>`insert into bank_imports (bank_account_id, filename, format, sha256, added, skipped)
      values (${konto.id}, 'alte.csv', 'dkb-csv', 'alte', 1000, 0) returning id`;
    await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, currency, counterparty_name, purpose, dedup_hash)
      select ${konto.id}, ${datei!.id}, ${TAG}, -8900, 'EUR', 'Alt', 'Zeile ' || n, 'alte-' || n from generate_series(1, 1000) n`;
    const viele = (anzahl: number) =>
      Array.from({ length: anzahl }, (_, n) => zahlung(n, "89.00", "Domains GmbH", { remittance_information: [`Rechnung ${n}`] }));
    await speichere(konto, abrufFrueher(konto, viele(1000)));
    expect((await speichere(konto, abruf(konto, viele(2000)).input)).added).toBe(1000);
    const start = performance.now();
    expect((await speichere(konto, abruf(konto, viele(2000)).input)).added).toBe(0);
    // Vorkommen je Inhalt mal alte Verbindungen durchzuprobieren dauerte hier rund 10 Sekunden
    expect(performance.now() - start).toBeLessThan(5000);
  }, 60_000);

  it("gleicht auch tausend Zahlungen über denselben Betrag zügig ab", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    const [datei] = await sql<{ id: string }[]>`insert into bank_imports (bank_account_id, filename, format, sha256, added, skipped)
      values (${konto.id}, 'viele.csv', 'dkb-csv', 'viele', 500, 0) returning id`;
    await sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, currency, counterparty_name, purpose, dedup_hash)
      select ${konto.id}, ${datei!.id}, ${TAG}, -8900, 'EUR', 'Domains GmbH', 'Zeile ' || n, 'viele-' || n from generate_series(1, 500) n`;
    const viele = Array.from({ length: 1000 }, (_, n) => zahlung(n, "89.00", `Kunde ${n}`, { remittance_information: ["Rechnung"] }));
    expect((await speichere(konto, abruf(konto, viele).input)).added).toBe(500);
    const start = performance.now();
    expect((await speichere(konto, abruf(konto, viele).input)).added).toBe(0);
    // Jede Zeile mit jedem Umsatz verglichen dauerte hier rund 20 Sekunden
    expect(performance.now() - start).toBeLessThan(5000);
  }, 60_000);

  it("hält fest, mit welchem Dateiumsatz eine Zahlung verbunden ist, und meldet es nur einmal", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    const umsatz = await ausDatei(konto, -8900);
    expect((await speichere(konto, abruf(konto, [lastschrift(0)]).input)).warnings).toHaveLength(1);
    expect((await speichere(konto, abruf(konto, [eingang(0), lastschrift(1)]).input)).warnings).toEqual([]);
    const [belegt] = await sql`select (select count(*)::int from import_movements where transaction_id = ${umsatz}) bewegungen,
      (select count(*)::int from bank_import_transactions where transaction_id = ${umsatz}) abrufe`;
    expect(belegt).toEqual({ bewegungen: 1, abrufe: 2 });
  });

  it("verbindet zwei gleiche Zahlungen mit zwei Dateiumsätzen, eine dritte kommt dazu", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await ausDatei(konto, -8900);
    await ausDatei(konto, -8900);
    expect((await speichere(konto, abruf(konto, [lastschrift(0), lastschrift(1)]).input)).added).toBe(0);
    const drei = [lastschrift(0), lastschrift(1), lastschrift(2)];
    expect((await speichere(konto, abruf(konto, drei).input)).added).toBe(1);
    expect((await speichere(konto, abruf(konto, drei).input)).added).toBe(0);
  });

  it("legt einen unter laufender Nummer verbundenen Dateiumsatz nicht neu an, wenn die Bank den Zweck ändert", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await ausDatei(konto, -8900);
    await speichere(konto, abrufFrueher(konto, [lastschrift(0)]));
    const geaendert = { ...lastschrift(0), remittance_information: ["Neuer Zweck"] };
    expect((await speichere(konto, abruf(konto, [geaendert]).input)).added).toBe(0);
  });

  it.each([true, false])("unterscheidet Zahlungen ohne IBAN und Verwendungszweck am Namen (aus Datei: %s)", async (datei) => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    if (datei) await ausDatei(konto, -500, { name: "Bäcker" });
    await speichere(konto, abruf(konto, [karte(0, "Bäcker")]).input);
    await speichere(konto, abruf(konto, [karte(0, "Kiosk"), karte(1, "Bäcker")]).input);
    expect((await speichere(konto, abruf(konto, [karte(0, "Kiosk"), karte(1, "Bäcker")]).input)).added).toBe(0);
    expect(await namen(konto)).toEqual([`Bäcker ${datei ? "dkb-csv" : "enablebanking"}`, "Kiosk enablebanking"]);
  });

  it.each([true, false])("legt nichts neu an, wenn die Bank nur den Namen ändert (aus Datei: %s)", async (datei) => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    if (datei) await ausDatei(konto, -500, { name: "Bäcker" });
    await speichere(konto, abruf(konto, [karte(0, "Bäcker")]).input);
    expect((await speichere(konto, abruf(konto, [karte(0, "Baeckerei Nord")]).input)).added).toBe(0);
  });

  it("lässt einem fest gebundenen Umsatz seinen Dateiumsatz; die laufende Zahlung über denselben Betrag kommt dazu", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await ausDatei(konto, -8900);
    const fest = zahlung(0, "89.00", "Fest", { entry_reference: "ABC-1" });
    expect((await speichere(konto, abruf(konto, [fest, lastschrift(0)]).input)).added).toBe(1);
  });

  it("verbraucht einen am Inhalt erkannten Dateiumsatz nicht noch für eine zweite Zahlung", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    const [gleich] = withDedupHashes(abruf(konto, [lastschrift(0)]).input.statement.transactions);
    await ausDatei(konto, -8900, { hash: gleich!.dedupHash });
    expect((await speichere(konto, abruf(konto, [andere(0), lastschrift(1)]).input)).added).toBe(1);
  });

  it("gleicht mehrfach vergebene Referenzen ohne laufende Nummer weiter nicht über Tag und Betrag ab", async () => {
    const konto = await neuesKonto();
    await speichere(konto, abruf(konto, []).input);
    await ausDatei(konto, -8900);
    const doppelt = (name: string) => zahlung(0, "89.00", name, { entry_reference: "DUP" });
    expect((await speichere(konto, abruf(konto, [doppelt("A"), doppelt("B")]).input)).added).toBe(2);
  });

  it("lässt die automatische Umbuchung zu, wenn nur ein Konflikt aus einer laufenden Nummer offen ist", async () => {
    await testfirma(sql, "SKR03", "soll");
    const { automatischZuordnen } = await import("./auto-zuordnung.ts");
    // Eigener Betrag: Umsätze der anderen Tests kämen sonst auch als Gegenseite in Frage, und mehrdeutige Paare bucht Haben nicht
    const { konto } = await mitKonflikt((nummer) => zahlung(nummer, "123.00", "Eigen"));
    const [eigen] = await sql<{ iban: string }[]>`update bank_accounts set auto_transfer_enabled = true, purpose = 'geschaeft'
      where id = ${konto.id} returning iban`;
    // Gegenseite von `zahlung`
    const [ziel] = await sql<{ id: string }[]>`insert into bank_accounts (name, iban, purpose, auto_transfer_enabled)
      values ('Steuerkonto', 'DE89370400440532013000', 'steuer', true) returning id`;
    await ausDatei({ id: ziel!.id, hash: "" }, 12300, { name: "Eigen", purpose: "Umbuchung", iban: eigen!.iban });
    expect(await automatischZuordnen()).toEqual({ gebucht: 2, fehler: [] });
    // `testfirma` leert den Bestand aller Tests davor, das dauert in der CI allein mehrere Sekunden
  }, 30_000);

  it("meldet für eine laufende Nummer keine mehrfach vergebene Referenz", async () => {
    expect(abruf(await neuesKonto(), [eingang(0), lastschrift(1)]).hinweise).toEqual([]);
  });
});
