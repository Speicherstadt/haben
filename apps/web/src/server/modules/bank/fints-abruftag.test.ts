import { type FintsTestbank, startFintsTestbank } from "@haben/import/fints-testbank";
import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fetchFromForConnect, storedFetchFrom } from "../../../lib/bank-connect.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const PRODUKT = "HABENTESTPRODUKT01";
const ACTOR = "test-user";
const BLZ = "12030000";
const GIRO = "DE02120300000000202051";
const RUECKLAGE = "DE12500105170648489890";
/** Umzug zum 1. Juli: Was davor liegt, steht in der alten Buchhaltung */
const UMZUG = "2026-07-01";
const HEUTE = "2026-10-21";

/** „Zugang ändern“ bei FinTS behält den Tag aus „Umsätze abrufen ab“ (#4211) */
describe.skipIf(!testDatabaseUrl)("„Zugang ändern“ mit gewähltem Abruftag (Postgres)", () => {
  let fints: typeof import("./fints.ts");
  let vorgang: typeof import("./fints-vorgang.ts");
  let sql: postgres.Sql;
  let bank: FintsTestbank;

  beforeAll(async () => {
    sql = await setupTestDb();
    process.env.FINTS_PRODUKT_ID = PRODUKT;
    fints = await import("./fints.ts");
    vorgang = await import("./fints-vorgang.ts");
  });

  beforeEach(async () => {
    await leeren(sql)`truncate fints_connections, import_sources, bank_transactions, bank_imports, bank_accounts cascade`;
    bank = await startFintsTestbank({
      produktId: PRODUKT,
      blz: BLZ,
      bankname: "Umzugsbank",
      konten: [
        { iban: GIRO, nummer: "0000202051", name: "Girokonto" },
        { iban: RUECKLAGE, nummer: "0648489890", name: "Rücklage" },
      ],
      umsaetze: {
        [GIRO]: [
          { tag: "2026-03-31", betrag: "12,00", name: "Bank", zweck: "Zinsen", ref: "G1" },
          { tag: "2026-08-03", betrag: "100,00", name: "Kunde AG", zweck: "RE-2026-0101", ref: "G2" },
        ],
      },
    });
  });

  afterEach(() => bank.schliessen());
  afterAll(() => sql?.end());

  /** Schickt das Formular mit dem Tag darin ab, bis zum ersten Abruf der gewählten Konten */
  async function absenden(imFormular: string, konten = [GIRO]) {
    const zugang = { blz: BLZ, url: bank.url, benutzer: "max", pin: "12345", fetchFrom: fetchFromForConnect(imFormular, HEUTE) };
    const wahl = await fints.fintsVerbinden(ACTOR, zugang, HEUTE);
    if (wahl.art !== "verfahren") throw new Error(`Verfahren erwartet, nicht ${wahl.art}`);
    const schritt = await vorgang.vorgangFortsetzen(ACTOR, wahl.vorgang, { verfahren: 921 });
    if (schritt.art !== "konten") throw new Error(`Kontenwahl erwartet, nicht ${schritt.art}`);
    return vorgang.vorgangFortsetzen(ACTOR, schritt.vorgang, { konten });
  }
  /** Verbinden, bei der TAN für die Umsätze abgebrochen: Der Zugang ist gespeichert, abgerufen ist noch nichts */
  async function abgebrochen(imFormular: string, konten?: string[]) {
    bank.zustand.scaBeiUmsaetzen = true;
    const tan = await absenden(imFormular, konten);
    bank.zustand.scaBeiUmsaetzen = false;
    if (tan.art !== "tan") throw new Error(`TAN erwartet, nicht ${tan.art}`);
    vorgang.vorgangVerwerfen(ACTOR, tan.vorgang);
  }
  /** Der Tag, mit dem „Zugang ändern“ das Formular öffnet */
  const imFormular = async () => storedFetchFrom((await fints.listFintsConnections())[0]!.accounts, HEUTE);
  /** Erster Tag der Abrufe je Konto */
  async function abrufTage(arbeit: () => Promise<unknown>) {
    const vorher = bank.zustand.anfragen.length;
    await arbeit();
    return Object.fromEntries(bank.zustand.anfragen.slice(vorher).flatMap((a) => (a.segmente.includes("HKKAZ") ? [[a.iban, a.von]] : [])));
  }
  const buchungstage = async () => (await sql`select booking_date::text as tag from bank_transactions order by 1`).map((r) => r.tag);

  it("beginnt nach abgebrochenem erstem Abruf am 1. Juli statt am 1. Januar, auch nach mehreren Versuchen", async () => {
    await abgebrochen(UMZUG);
    await abgebrochen(await imFormular());
    expect(await abrufTage(async () => absenden(await imFormular()))).toEqual({ [GIRO]: UMZUG });
    expect(await buchungstage()).toEqual(["2026-08-03"]);
  });

  it("zeigt bei einem schon abgerufenen Konto dessen Tag und nimmt ihn für ein Konto, das dazukommt", async () => {
    await absenden(UMZUG);
    expect(await imFormular()).toBe(UMZUG);
    expect(await abrufTage(async () => absenden(await imFormular(), [GIRO, RUECKLAGE]))).toEqual({ [GIRO]: "2026-10-14", [RUECKLAGE]: UMZUG });
    expect(await buchungstage()).toEqual(["2026-08-03"]);
  });

  it.each([
    ["ein anderer Tag", "2026-09-01"],
    ["der Jahresbeginn", "2026-01-01"],
  ])("nimmt den Tag, den die Person dort neu wählt: %s", async (_fall, gewaehlt) => {
    await abgebrochen(UMZUG);
    await abgebrochen(gewaehlt);
    expect(await imFormular()).toBe(gewaehlt);
    expect(await abrufTage(async () => absenden(await imFormular()))).toEqual({ [GIRO]: gewaehlt });
  });

  it("schließt ohne gewählten Tag weiter an Umsätze aus einer Datei an", async () => {
    await abgebrochen("2026-01-01");
    await sql`
      with datei as (
        insert into bank_imports (bank_account_id, filename, sha256, format, period_from, period_to, added, skipped)
        select id, 'umsaetze.csv', 'datei', 'csv', '2025-12-01', '2025-12-10', 1, 0 from bank_accounts where iban = ${GIRO} returning id, bank_account_id)
      insert into bank_transactions (bank_account_id, import_id, booking_date, amount, purpose, dedup_hash)
      select bank_account_id, id, '2025-12-10', 500, 'Aus einer Datei', 'datei' from datei`;
    expect(await imFormular()).toBe("2026-01-01");
    expect(await abrufTage(async () => absenden(await imFormular()))).toEqual({ [GIRO]: "2025-12-11" });
  });
});
