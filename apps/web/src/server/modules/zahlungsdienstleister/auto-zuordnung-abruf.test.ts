import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PayPalClient } from "@haben/import";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { testfirma, testkunde, testrechnung } from "../auswertungen/test-automatik.ts";
import { alsPayPal } from "./test-verbindung.ts";

/*
 * Nach dem Abruf über die API ordnet Haben eindeutige Zahlungseingänge gleich zu, wenn es am Konto des Dienstleisters
 * eingeschaltet ist (#3714). Die PayPal-API ist nachgebaut wie in paypal.test.ts; eine Zahlung mit Gebühr, alles erfunden.
 */

const JETZT = new Date("2026-10-07T10:00:00Z");
const BESTELLUNG = "4000123456";
const ZAHLUNG = {
  transaction_info: {
    transaction_id: "9XY12345AB678901C",
    transaction_event_code: "T0006",
    transaction_initiation_date: "2026-10-06T09:14:00+0000",
    transaction_amount: { currency_code: "EUR", value: "595.00" },
    fee_amount: { currency_code: "EUR", value: "-15.00" },
    transaction_status: "S",
    transaction_subject: `Bestellung ${BESTELLUNG}`,
  },
  payer_info: { payer_name: { full_name: "Erika Beispiel" } },
};

/** Zahlung ohne Betreff und Namen in der Rückbuchung: Nur die Kennung der Zahlung verbindet beide */
const RUECKBUCHUNG = {
  transaction_info: {
    transaction_id: "9XY12345AB678902D",
    paypal_reference_id: ZAHLUNG.transaction_info.transaction_id,
    paypal_reference_id_type: "TXN",
    transaction_event_code: "T1106",
    transaction_initiation_date: "2026-10-06T11:14:00+0000",
    transaction_amount: { currency_code: "EUR", value: "-595.00" },
    transaction_status: "S",
  },
};
let ereignisse: object[] = [ZAHLUNG];

const fetchAttrappe = (async (input: string | URL | Request) => {
  const { pathname, searchParams } = new URL(String(input));
  if (pathname === "/v1/oauth2/token") return Response.json({ access_token: "token", expires_in: 3600 });
  if (pathname === "/v1/reporting/balances") return Response.json({ account_id: "BEISPIELHAENDLER1" });
  const zeit = Date.parse("2026-10-06T09:14:00Z");
  const imFenster = Date.parse(searchParams.get("start_date")!) <= zeit && zeit <= Date.parse(searchParams.get("end_date")!);
  return Response.json({ transaction_details: imFenster ? ereignisse : [], page: 1, total_pages: 1 });
}) as typeof fetch;

describe.skipIf(!testDatabaseUrl)("Automatische Zuordnung nach dem Abruf eines Zahlungsdienstleisters (Postgres)", () => {
  let paypal: ReturnType<typeof alsPayPal>;
  let bank: typeof import("../bank/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    paypal = alsPayPal(await import("./index.ts"));
    bank = await import("../bank/index.ts");
    paypal.setPayPalClientFactory((options) => new PayPalClient({ ...options, fetch: fetchAttrappe, now: () => JETZT.getTime(), sleep: async () => {} }));
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    ereignisse = [ZAHLUNG];
    await leeren(sql)`truncate psp_connections, import_movements, import_batches, import_sources, bank_transactions, bank_imports, bank_accounts cascade`;
    await testfirma(sql);
    await paypal.savePayPalConnection(actor, { clientId: "AaBbCcDdEeFf1234clientid", clientSecret: "EsEcRetSecretWertGeheim5678", fetchFrom: "2026-10-01" });
  });

  const einschalten = async () => {
    const [konto] = await sql<{ id: string; name: string }[]>`select id, name from bank_accounts where provider = 'paypal'`;
    await bank.updateAccount(actor, { id: konto!.id, name: konto!.name, autoAllocationEnabled: true });
  };
  const gebucht = () => sql<{ amount: number; invoice_id: string }[]>`select amount, invoice_id from allocations`;

  it("bucht die Zahlung gleich nach dem Abruf brutto, die Gebühr bleibt offen", async () => {
    const rechnung = await testrechnung(await testkunde(), { bestellnummer: BESTELLUNG });
    await einschalten();
    expect(await paypal.syncPayPal(actor, JETZT)).toMatchObject({ added: 2, error: null });
    expect(await gebucht()).toEqual([{ amount: 595_00, invoice_id: rechnung.id }]);
  });

  it("eine Zahlung, die PayPal schon zurückgebucht hat, bezahlt die Rechnung nicht", async () => {
    await testrechnung(await testkunde(), { bestellnummer: BESTELLUNG });
    await einschalten();
    ereignisse = [{ ...ZAHLUNG, transaction_info: { ...ZAHLUNG.transaction_info, transaction_status: "V" } }, RUECKBUCHUNG];
    expect(await paypal.syncPayPal(actor, JETZT)).toMatchObject({ added: 3, error: null });
    expect(await gebucht()).toEqual([]);
  });

  it.each([
    ["eine andere Zahlung desselben Käufers: die Rechnung ist bezahlt", "9XY12345AB678909Z", "", "2026-10-06"],
    ["die zweite von zwei Zahlungen: die erste bezahlt die Rechnung", "9XY12345AB678903E", `Bestellung ${BESTELLUNG}`, "2026-10-05"],
  ])("die Erstattung nennt mit ihrer Kennung %s", async (_fall, bezug, betreff, tag) => {
    const rechnung = await testrechnung(await testkunde(), { bestellnummer: BESTELLUNG });
    await einschalten();
    const erste = { ...ZAHLUNG, transaction_info: { ...ZAHLUNG.transaction_info, transaction_initiation_date: `${tag}T09:14:00+0000` } };
    const zweite = { ...ZAHLUNG, transaction_info: { ...ZAHLUNG.transaction_info, transaction_id: "9XY12345AB678903E" } };
    const erstattung = {
      ...ZAHLUNG,
      transaction_info: { ...RUECKBUCHUNG.transaction_info, transaction_event_code: "T1107", paypal_reference_id: bezug, transaction_subject: betreff },
    };
    ereignisse = betreff ? [erste, zweite, erstattung] : [erste, erstattung];
    expect(await paypal.syncPayPal(actor, JETZT)).toMatchObject({ error: null });
    const [zuordnung, ...weitere] = await sql<{ tag: string; invoice_id: string }[]>`
      select t.booking_date::text as tag, a.invoice_id from allocations a join bank_transactions t on t.id = a.transaction_id`;
    expect([zuordnung, weitere]).toEqual([{ tag, invoice_id: rechnung.id }, []]);
  });

  it("ohne die Einstellung bucht der Abruf nichts", async () => {
    await testrechnung(await testkunde(), { bestellnummer: BESTELLUNG });
    expect(await paypal.syncPayPal(actor, JETZT)).toMatchObject({ added: 2, error: null });
    expect(await gebucht()).toEqual([]);
  });

  it("ein Abruf ohne neue Umsätze startet keinen Lauf; eine später festgeschriebene Rechnung bucht der stündliche", async () => {
    await einschalten();
    await paypal.syncPayPal(actor, JETZT);
    const rechnung = await testrechnung(await testkunde(), { bestellnummer: BESTELLUNG });
    expect(await paypal.syncPayPal(actor, JETZT)).toMatchObject({ added: 0 });
    expect(await gebucht()).toEqual([]);
    expect(await bank.automatischZuordnen({ einmalMelden: true })).toEqual({ gebucht: 1, fehler: [] });
    expect(await gebucht()).toEqual([{ amount: 595_00, invoice_id: rechnung.id }]);
  });

  it("scheitert die Buchung, gelingt der Abruf trotzdem, und der Grund steht im Log", async () => {
    await testrechnung(await testkunde(), { bestellnummer: BESTELLUNG });
    await einschalten();
    await sql`insert into vat_returns (year, month, status, kz81, kz86, kz66, kz83, sent_at) values (2026, 10, 'sent', 0, 0, 0, 0, now())`;
    const warnung = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(await paypal.syncPayPal(actor, JETZT)).toMatchObject({ added: 2, error: null });
      expect(warnung).toHaveBeenCalledWith(expect.stringContaining("schon gemeldet"));
    } finally {
      warnung.mockRestore();
    }
    expect(await gebucht()).toEqual([]);
  });
});
