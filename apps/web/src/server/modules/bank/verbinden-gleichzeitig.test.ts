import { type FintsTestbank, startFintsTestbank } from "@haben/import/fints-testbank";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { sperrtest } from "../../testdaten/test-banksperren.ts";
import { today } from "../../today.ts";
import { fakeVivid, konto, umsatz } from "./test-vivid.ts";

const PRODUKT = "HABENTESTPRODUKT01";
const IBAN = "DE89370400440532013000";

/*
 * Zwei Personen oder zwei Tabs verbinden denselben Zugang zum ersten Mal zur selben Zeit. Solange es keine Verbindung gibt,
 * ist auch keine Zeile da, an der `verbindungenSperren` den zweiten Vorgang aufhalten könnte.
 */
describe.skipIf(!testDatabaseUrl)("Zwei erste Verbindungen zur selben Zeit (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let sql: postgres.Sql;
  let fintsBank: FintsTestbank;
  const vivid = fakeVivid([konto("konto-haupt", IBAN, "Hauptkonto")]);

  beforeAll(async () => {
    sql = await setupTestDb();
    process.env.FINTS_PRODUKT_ID = PRODUKT;
    bank = await import("./index.ts");
    bank.setVividClientFactory((o) => vivid.client(o.apiKey));
    fintsBank = await startFintsTestbank({ produktId: PRODUKT, bankname: "Testbank", konten: [{ iban: IBAN, nummer: "0532013000", name: "Girokonto" }] });
  });

  afterAll(async () => {
    await fintsBank?.schliessen();
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate vivid_connections, fints_connections, bank_transactions, bank_imports, bank_accounts cascade`;
    vivid.state.transactions["konto-haupt"] = [umsatz("u-1", today(), "-12.50")];
  });

  const mitVivid = (actor: string) => async () => {
    expect(await bank.vividVerbinden(actor, { apiKey: "vivid_sk_v1_testschluessel" })).toMatchObject({ ok: true });
  };
  const mitFints = (actor: string) => async () => {
    const wahl = await bank.fintsVerbinden(actor, { blz: "12030000", url: fintsBank.url, benutzer: "max", pin: "12345" });
    if (wahl.art !== "verfahren") throw new Error("Verfahren erwartet");
    expect(await bank.fintsFortsetzen(actor, wahl.vorgang, { verfahren: 921 })).toMatchObject({ art: "fertig", ok: true });
  };

  it.each([
    { weg: "Vivid", stand: "ein neues Konto", verbinden: mitVivid, vorhanden: false },
    { weg: "Vivid", stand: "ein vorhandenes Konto", verbinden: mitVivid, vorhanden: true },
    { weg: "FinTS", stand: "ein neues Konto", verbinden: mitFints, vorhanden: false },
    { weg: "FinTS", stand: "ein vorhandenes Konto", verbinden: mitFints, vorhanden: true },
  ])("$weg, $stand: Beide gelingen, und es bleibt eine Verbindung", async ({ verbinden, vorhanden }) => {
    if (vorhanden) await sql`insert into bank_accounts (name, iban) values ('Hauptkonto', ${IBAN})`;
    const { gleichzeitig, protokoll } = sperrtest(sql);
    expect(await gleichzeitig(protokoll, verbinden("person-1"), verbinden("person-2"))).toEqual([]);
    expect(await sql`select iban from bank_accounts`).toEqual([{ iban: IBAN }]);
    const verbindungen = await sql`select jsonb_array_length(accounts)::int as konten from vivid_connections
      union all select jsonb_array_length(accounts)::int from fints_connections`;
    expect(verbindungen).toEqual([{ konten: 1 }]);
    const umsaetze = await sql`select amount::int as betrag from bank_transactions`;
    expect(umsaetze).toEqual(verbinden === mitVivid ? [{ betrag: -1250 }] : []);
  });
});
