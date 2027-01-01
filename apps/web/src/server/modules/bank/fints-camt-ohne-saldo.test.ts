import { camtBericht, type FintsTestbank, startFintsTestbank } from "@haben/import/fints-testbank";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bankkontoStand } from "../../../lib/kontenkarten.ts";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const PRODUKT = "HABENTESTPRODUKT01";
const ACTOR = "test-user";
const IBAN = "DE02120300000000202051";

const RECHNUNG = { tag: "2026-10-05", betrag: "100,00", name: "Muster GmbH", iban: "DE89370400440532013000", zweck: "Rechnung RE-2026-0042", ref: "A1" };
const TELEFON = { tag: "2026-10-20", betrag: "-49,99", name: "Telekom", zweck: "Telefon 10/2026", ref: "A2" };
const PORTO = { tag: "2026-10-21", betrag: "-5,00", name: "Post", zweck: "Porto", ref: "A3" };
const ZINSEN = { tag: "2026-10-22", betrag: "1,00", name: "Bank", zweck: "Zinsen", ref: "A4" };

/**
 * Eine Bank, die CAMT mal ohne und mal mit Saldo schickt (Speicherstadt/haben#2487, #2629), gegen die nachgebaute Bank
 * (@haben/import/fints-testbank). Die Fälle bauen aufeinander auf, wie die Abrufe Tag für Tag.
 */
describe.skipIf(!testDatabaseUrl)("Kontoabruf über FinTS mit CAMT ohne Saldo (Postgres)", () => {
  let abruf: typeof import("./fints-abruf.ts");
  let konten: typeof import("./accounts.ts");
  let abgleich: typeof import("../auswertungen/abgleich-bank.ts");
  let sql: postgres.Sql;
  let bank: FintsTestbank;

  const verbindung = async () => (await sql`select * from fints_connections`)[0]!;
  const umsaetze = async () =>
    (await sql`select booking_date::text as tag, amount::int as betrag from bank_transactions order by booking_date`).map((u) => [u.tag, u.betrag]);
  const letzterImport = async () =>
    (await sql`select opening_balance::int as anfang, closing_balance::int as ende from bank_imports order by created_at desc limit 1`)[0];
  /** Kontostand auf der Kachel, in der Übersicht und in der Liquidität */
  const kontostand = async () => bankkontoStand((await konten.listAccounts())[0]!);

  /** Abruf an diesem Tag, die Bank schickt diese Nachrichten; sie beginnen wie der Zeitraum des Abrufs eine Woche vor dem letzten Stand */
  async function abrufen(today: string, ...nachrichten: string[]) {
    bank.zustand.camtXml = { [IBAN]: nachrichten };
    const schritt = await abruf.fintsAbrufen(ACTOR, (await verbindung()).id, today);
    if (schritt.art !== "fertig") throw new Error("Abruf ohne TAN erwartet");
    return schritt;
  }

  beforeAll(async () => {
    sql = await setupTestDb();
    process.env.FINTS_PRODUKT_ID = PRODUKT;
    bank = await startFintsTestbank({ produktId: PRODUKT, bankname: "Testbank", konten: [{ iban: IBAN, nummer: "0000202051", name: "Girokonto" }] });
    bank.zustand.camt = true;
    abruf = await import("./fints-abruf.ts");
    konten = await import("./accounts.ts");
    abgleich = await import("../auswertungen/abgleich-bank.ts");
  });

  afterAll(async () => {
    await bank?.schliessen();
    await sql?.end();
  });

  it("holt beim Verbinden die Umsätze und nennt keinen Kontostand statt 0 €", async () => {
    const fints = await import("./fints.ts");
    const vorgang = await import("./fints-vorgang.ts");
    bank.zustand.camtXml = { [IBAN]: [camtBericht(IBAN, { buchungen: [RECHNUNG, TELEFON] })] };
    const wahl = await fints.fintsVerbinden(ACTOR, { blz: "12030000", url: bank.url, benutzer: "max", pin: "12345" }, "2026-10-20");
    if (wahl.art !== "verfahren") throw new Error("Verfahren erwartet");
    expect(await vorgang.vorgangFortsetzen(ACTOR, wahl.vorgang, { verfahren: 921 })).toMatchObject({ art: "fertig", ok: true, neu: 2 });

    expect(await umsaetze()).toEqual([
      ["2026-10-05", 10000],
      ["2026-10-20", -4999],
    ]);
    expect(await letzterImport()).toEqual({ anfang: null, ende: null });
    expect(await kontostand()).toBeNull();
    // Wie bei einer CSV ohne Salden: Mit einem Anfangsbestand von Hand rechnet Haben den Stand selbst
    expect((await konten.listAccounts())[0]).toMatchObject({ anfangsbestandMoeglich: true, stichtagVorschlag: "2026-10-04" });
  });

  it("legt beim nächsten Abruf nur den neuen Umsatz an und meldet keine Lücke", async () => {
    expect(await abrufen("2026-10-21", camtBericht(IBAN, { buchungen: [TELEFON] }), camtBericht(IBAN, { buchungen: [PORTO] }))).toMatchObject({
      ok: true,
      neu: 1,
      hinweise: [],
    });
    expect(await umsaetze()).toHaveLength(3);
  });

  it("legt nichts doppelt an, wenn die Bank dieselben Umsätze mit Saldo schickt, und zeigt dann ihren Kontostand", async () => {
    const mitSaldo = camtBericht(IBAN, { saldo: "100,00", tag: "2026-10-21", buchungen: [TELEFON, PORTO] });
    expect(await abrufen("2026-10-21", mitSaldo)).toMatchObject({ ok: true, neu: 0 });
    expect(await letzterImport()).toEqual({ anfang: 10000, ende: 4501 });
    expect(await kontostand()).toBe(4501);
  });

  it("rechnet nach einem weiteren Abruf ohne Saldo vom letzten Kontostand weiter, und die Bank bestätigt ihn danach (#4343)", async () => {
    expect(await abrufen("2026-10-22", camtBericht(IBAN, { buchungen: [TELEFON, PORTO, ZINSEN] }))).toMatchObject({ ok: true, neu: 1, hinweise: [] });
    // 45,01 € vom 21.10. plus 1,00 € Zinsen
    expect(await kontostand()).toBe(4601);
    expect((await konten.listAccounts())[0]!.letzterBankstand).toEqual({ stand: 4601, vom: "2026-10-21", danach: "eingerechnet" });
    expect(await abgleich.bankZeilen()).toEqual([]);

    expect(await abrufen("2026-10-23", camtBericht(IBAN, { saldo: "100,00", tag: "2026-10-23", buchungen: [TELEFON, PORTO, ZINSEN] }))).toMatchObject({
      ok: true,
      neu: 0,
    });
    expect(await kontostand()).toBe(4601);
    expect(await abgleich.bankZeilen()).toEqual([]);
  });

  it("speichert nichts und behält den Abrufstand, wenn einem Umsatz ohne Saldo der Betrag fehlt", async () => {
    const vorher = await umsaetze();
    const { accounts } = await verbindung();
    const neu = { ...PORTO, tag: "2026-10-24", ref: "A5" };
    const kaputt = camtBericht(IBAN, { buchungen: [ZINSEN, neu] }).replace('<Amt Ccy="EUR">5.00</Amt>', "");
    const fertig = await abrufen("2026-10-24", kaputt);
    expect(fertig).toMatchObject({ ok: false, neu: 0 });
    expect(fertig.meldung).toContain("Umsatz 2 in Bericht 1: Amt fehlt oder ist nicht lesbar");
    expect(await umsaetze()).toEqual(vorher);
    expect(await verbindung()).toMatchObject({ status: "aktiv", last_error: fertig.meldung, accounts });

    // Schickt die Bank den Umsatz vollständig, kommt er mit dem nächsten Abruf
    expect(await abrufen("2026-10-24", camtBericht(IBAN, { buchungen: [ZINSEN, neu] }))).toMatchObject({ ok: true, neu: 1 });
  });
});
