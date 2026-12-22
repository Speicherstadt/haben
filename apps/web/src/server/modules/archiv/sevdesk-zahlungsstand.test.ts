import { unzipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { sevdeskKonto } from "./test-sevdesk-konto.ts";

/*
 * #2645: Ein Beleg war beim ersten Abruf aus sevDesk offen und wird dort danach bezahlt. Der erneute Abruf trägt den neuen
 * Zahlungsstand mit seinen Zuordnungen nach; die Archivkopie bleibt, wie sie ist. Alle Vorgänge über 119 € vom 10.11.2025.
 */
const actor = "test-user";
const STICHTAG = "2025-12-31";

// Je Test mehrere ganze Abrufe
describe.skipIf(!testDatabaseUrl)("Zahlungsstand aus einem späteren sevDesk-Abruf (Postgres)", { timeout: 30_000 }, () => {
  let sql: postgres.Sql;
  let archive: typeof import("./umzug-abgleich.ts") & typeof import("./umzug-belege.ts");
  let legacy: typeof import("./legacy-open.ts");
  let sevdesk: typeof import("./sevdesk.ts");
  let importPkg: typeof import("@haben/import");
  let konto: ReturnType<typeof sevdeskKonto>;

  const firma = (versteuerung: string, kontenrahmen: string) =>
    sql`update company set versteuerung = ${versteuerung}, kontenrahmen = ${kontenrahmen} where id = 1`;
  const client = (signal?: AbortSignal) =>
    new importPkg.SevdeskClient({ apiKey: "x".repeat(32), signal, fetch: konto.fetch, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} });

  beforeAll(async () => {
    sql = await setupTestDb();
    archive = { ...(await import("./umzug-abgleich.ts")), ...(await import("./umzug-belege.ts")) };
    legacy = await import("./legacy-open.ts");
    sevdesk = await import("./sevdesk.ts");
    importPkg = await import("@haben/import");
  }, 60_000);

  beforeEach(async () => {
    await leeren(sql)`truncate journal_lines, journal_entries, document_amounts, documents, invoice_lines, invoices, legacy_voucher_payments,
      lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, sevdesk_connection, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
      'DE123456789', 'BY', 'DE89370400440532013000', 'ist', 'SKR03')`;
    konto = sevdeskKonto();
    sevdesk.setSevdeskClientFactory(({ signal }) => client(signal));
    await sevdesk.saveSevdeskKey(actor, "0123456789abcdef0123456789abcdef");
  });

  afterAll(async () => {
    await sql?.end();
  });

  const abruf = async () => {
    await sevdesk.startSevdeskImport(actor, { wait: true });
    const lauf = (await sevdesk.latestSevdeskImport())!;
    expect(lauf).toMatchObject({ status: "fertig", error: null });
    return lauf;
  };
  const idOf = async (lexofficeId: string) => (await sql`select id from lexoffice_vouchers where lexoffice_id = ${lexofficeId}`)[0]!.id as string;
  const kopie = async (lexofficeId: string) => (await sql`select * from lexoffice_vouchers where lexoffice_id = ${lexofficeId}`)[0]!;
  const offen = async (lexofficeId: string, stichtag = STICHTAG) => {
    const id = await idOf(lexofficeId);
    return (await legacy.openLegacyItems(stichtag)).find((i) => i.id === id);
  };
  const detail = async (lexofficeId: string) => (await archive.legacyVoucherDetail(await idOf(lexofficeId)))!.voucher;
  const nachtraege = async (lexofficeId: string) =>
    (
      await sql`select s.status, s.payment->>'status' as zahlung, (s.payment->>'openAmount')::int as offen from legacy_payment_states s
      join lexoffice_vouchers v on v.id = s.voucher_id where v.lexoffice_id = ${lexofficeId} order by s.created_at`
    ).map((r) => ({ ...r }));

  it("trägt eine Zahlung vor dem Stichtag nach: kein offener Posten mehr, Zahlung mit Datum und Betrag, Archivkopie unverändert", async () => {
    konto.rechnung("1");
    await abruf();
    const vorher = await kopie("invoice/1");
    expect(await offen("invoice/1")).toMatchObject({ open: 11_900 });

    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
    await abruf();
    expect(await offen("invoice/1")).toBeUndefined();
    expect(await detail("invoice/1")).toMatchObject({
      status: "paid",
      paymentHistoryIssue: null,
      paymentStateAt: expect.any(Date),
      payment: { status: "balanced", openAmount: 0, items: [{ date: "2025-12-15", amount: 11_900, account: "Geschäftskonto" }] },
    });
    expect(await kopie("invoice/1")).toEqual(vorher);
    // Vor der Zahlung war der Beleg offen
    expect(await offen("invoice/1", "2025-11-30")).toMatchObject({ open: 11_900, paidAfter: 11_900, openKnown: true });
  });

  it("legt ohne Änderung keinen Nachtrag an und jeden Nachtrag samt Zahlung nur einmal", async () => {
    konto.rechnung("1");
    konto.rechnung("2");
    await abruf();
    await abruf();
    expect(await sql`select 1 from legacy_payment_states`).toHaveLength(0);
    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
    await abruf();
    await abruf();
    await abruf();
    expect(await nachtraege("invoice/1")).toEqual([{ status: "paid", zahlung: "balanced", offen: 0 }]);
    expect(await nachtraege("invoice/2")).toEqual([]);
    expect(await sql`select 1 from legacy_voucher_payments`).toHaveLength(1);
  });

  it("rechnet Teilzahlungen vor und nach dem Stichtag nach dem jeweils jüngsten Stand", async () => {
    konto.rechnung("1");
    await abruf();
    konto.zahlen("Invoice", "1", { betrag: 50, datum: "2025-12-20" });
    await abruf();
    expect(await offen("invoice/1")).toMatchObject({ open: 6_900, paidAfter: 0, openKnown: true, blocker: expect.stringMatching(/teilweise bezahlt/) });
    konto.zahlen("Invoice", "1", { betrag: 69, datum: "2026-01-10" });
    await abruf();
    expect(await offen("invoice/1")).toMatchObject({ open: 6_900, paidAfter: 6_900, openKnown: true });
    expect((await detail("invoice/1")).payment!.items).toMatchObject([
      { date: "2025-12-20", amount: 5_000 },
      { date: "2026-01-10", amount: 6_900 },
    ]);
    expect(await nachtraege("invoice/1")).toMatchObject([{ zahlung: "partlyPaid", offen: 6_900 }, { zahlung: "balanced" }]);
  });

  it("lässt einen erst nach dem Stichtag bezahlten Beleg als offenen Posten stehen", async () => {
    konto.rechnung("1");
    await abruf();
    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2026-01-20" });
    await abruf();
    expect(await offen("invoice/1")).toMatchObject({ open: 11_900, paidAfter: 11_900, openKnown: true, blocker: null });
  });

  it("gleicht mit Skonto und mit einem fehlenden Cent aus der Korrektur aus", async () => {
    konto.rechnung("1");
    konto.beleg("2");
    await abruf();
    konto.zahlen("Invoice", "1", { betrag: 116.62, datum: "2025-12-15", korrektur: { art: "CB", betrag: 2.38 } });
    konto.zahlen("Voucher", "2", { betrag: 118.99, datum: "2025-12-16", korrektur: { art: "O", betrag: 0.01 } });
    await abruf();
    expect((await detail("invoice/1")).payment!.items).toMatchObject([
      { type: "partPaymentFinancialTransaction", amount: 11_662 },
      { type: "cashDiscount", amount: 238, date: "2025-12-15" },
    ]);
    expect((await detail("voucher/2")).payment!.items).toMatchObject([{ amount: -11_899 }, { type: "paymentDifference", amount: -1 }]);
    for (const id of ["invoice/1", "voucher/2"]) {
      expect((await detail(id)).paymentHistoryIssue).toBeNull();
      expect(await offen(id)).toBeUndefined();
    }
  });

  it("trägt eine Zahlung ohne Bankumsatz und die Erstattung einer Gutschrift nach", async () => {
    konto.beleg("1");
    konto.gutschrift("2");
    await abruf();
    expect(await offen("creditnote/2")).toMatchObject({ open: 11_900, claim: "payable" });
    konto.zahlen("Voucher", "1", { betrag: 119, datum: "2025-12-15", ohneBank: true });
    konto.zahlen("CreditNote", "2", { betrag: 119, datum: "2025-12-15" });
    await abruf();
    expect((await detail("voucher/1")).payment!.items).toMatchObject([
      { type: "manualPayment", date: "2025-12-15", amount: -11_900, account: "ohne Bankumsatz" },
    ]);
    expect((await detail("creditnote/2")).payment!.items).toMatchObject([{ date: "2025-12-15", amount: -11_900 }]);
    for (const id of ["voucher/1", "creditnote/2"]) {
      expect((await detail(id)).paymentHistoryIssue).toBeNull();
      expect(await offen(id)).toBeUndefined();
    }
  });

  it("führt einen Beleg nach einer aufgehobenen Zahlung wieder als offen", async () => {
    konto.rechnung("1");
    konto.rechnung("2");
    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-11-20" });
    konto.zahlen("Invoice", "2", { betrag: 50, datum: "2025-11-20", ohneBank: true });
    await abruf();
    expect(await offen("invoice/1")).toBeUndefined();
    expect(await offen("invoice/2")).toMatchObject({ open: 6_900 });
    konto.aufheben("Invoice", "1");
    konto.aufheben("Invoice", "2");
    await abruf();
    for (const id of ["invoice/1", "invoice/2"]) {
      expect(await detail(id)).toMatchObject({ status: "open", paymentHistoryIssue: null, payment: { status: "open", openAmount: 11_900, items: [] } });
      expect(await offen(id)).toMatchObject({ open: 11_900, openKnown: true, blocker: null });
    }
    // Dieselbe Rechnung später anders bezahlt: nur die neue Zahlung zählt
    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-22" });
    await abruf();
    expect((await detail("invoice/1")).payment!.items).toMatchObject([{ date: "2025-12-22", amount: 11_900 }]);
    expect(await offen("invoice/1", "2025-11-30")).toMatchObject({ open: 11_900 });
  });

  it("lässt eine Rechnung nach einem späteren Storno storniert, auch nach einer zuvor aufgehobenen Zahlung", async () => {
    konto.rechnung("1");
    konto.rechnung("2");
    konto.zahlen("Invoice", "2", { betrag: 50, datum: "2025-11-20" });
    await abruf();
    konto.aufheben("Invoice", "2");
    konto.stornieren("1", "11", "2025-12-01");
    konto.stornieren("2", "12", "2025-12-01");
    await abruf();
    for (const id of ["invoice/1", "invoice/2", "invoice/11", "invoice/12"]) {
      expect(await detail(id)).toMatchObject({ paymentHistoryIssue: null, payment: { status: "cancelled", openAmount: 0, items: [] } });
      expect(await offen(id)).toBeUndefined();
    }
    await abruf();
    expect(await nachtraege("invoice/1")).toHaveLength(1);
  });

  it("sperrt den Beleg, wenn die Zuordnungen den neuen Stand nicht ergeben, statt ihn still als offen oder bezahlt zu führen", async () => {
    konto.rechnung("1");
    konto.rechnung("2");
    await abruf();
    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2026-01-20", ohneNachweis: true });
    konto.zahlen("Invoice", "2", { betrag: 50, datum: "2025-12-15" });
    konto.zahlen("Invoice", "2", { betrag: 69, datum: "2026-01-20", ohneNachweis: true });
    await abruf();
    await abruf();
    for (const id of ["invoice/1", "invoice/2"]) {
      expect(await offen(id)).toMatchObject({ openKnown: false, blocker: expect.stringMatching(/Zahlungshistorie/) });
      expect((await detail(id)).payment!.items).toEqual([]);
      expect(await nachtraege(id)).toHaveLength(1);
    }
    expect((await detail("invoice/2")).paymentHistoryIssue).toMatch(/50,00\s€ von 119,00\s€/);
  });

  it("sperrt den Beleg nach einem fehlgeschlagenen Zahlungsabruf und klärt ihn beim nächsten", async () => {
    konto.rechnung("1");
    await abruf();
    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
    konto.zustand.zuordnungenStatus = 500;
    expect((await abruf()).progress.failed).toMatchObject([{ message: expect.stringMatching(/Einzelzahlungen/) }]);
    expect((await detail("invoice/1")).paymentHistoryIssue).toMatch(/Zahlungshistorie/);
    // Ohne den Endpunkt (404) ist der Abruf kein Fehler, die Zahlung aber genauso wenig belegt
    konto.zustand.zuordnungenStatus = 404;
    expect((await abruf()).progress.failed).toEqual([]);
    expect((await detail("invoice/1")).paymentHistoryIssue).toMatch(/Zahlungshistorie/);
    konto.zustand.zuordnungenStatus = 200;
    await abruf();
    expect(await offen("invoice/1")).toBeUndefined();
    expect((await detail("invoice/1")).payment!.items).toMatchObject([{ date: "2025-12-15", amount: 11_900 }]);
  });

  it("nimmt aus einer älteren Sicherung der Web-Oberfläche keinen Zahlungsstand, aus einer neueren schon", async () => {
    const sicherung = (erstellt: string) => sevdesk.launchSevdeskImport(actor, client, { wait: true, web: { stichtag: erstellt.slice(0, 10), erstellt } });
    const vorDemAbruf = new Date(Date.now() - 86_400_000).toISOString();
    konto.rechnung("1");
    await abruf();
    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
    await sicherung(vorDemAbruf);
    expect(await nachtraege("invoice/1")).toEqual([]);
    await sicherung(new Date().toISOString());
    expect(await nachtraege("invoice/1")).toMatchObject([{ zahlung: "balanced" }]);
    // Der alte Stand überschreibt den neuen nicht
    konto.aufheben("Invoice", "1");
    await sicherung(vorDemAbruf);
    expect(await nachtraege("invoice/1")).toHaveLength(1);
  });

  describe.each(["SKR03", "SKR04"])("Umsatzsteuer bei %s", (kontenrahmen) => {
    const monat = async (m: string) => {
      const jahr = (await archive.reconciliation()).years.find((y) => y.year === Number(m.slice(0, 4)));
      expect(jahr?.vatIssue ?? null).toBeNull();
      return jahr?.vat.find((v) => v.month === m);
    };
    beforeEach(async () => {
      konto.rechnung("1");
      konto.rechnung("2");
      // Der Abgleich zeigt nur Jahre mit Belegen
      konto.rechnung("9", { invoiceDate: "2026-02-10T00:00:00+01:00" });
      await abruf();
      konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
      konto.zahlen("Invoice", "2", { betrag: 116.62, datum: "2026-01-10", korrektur: { art: "CB", betrag: 2.38 } });
    });

    it("Ist: die Steuer fällt in den Monat der nachgetragenen Zahlung", async () => {
      await firma("ist", kontenrahmen);
      expect(await monat("2025-12")).toBeUndefined();
      await abruf();
      expect(await monat("2025-11")).toBeUndefined();
      expect(await monat("2025-12")).toMatchObject({ kz81: 10_000, tax81: 1_900 });
      expect(await monat("2026-01")).toMatchObject({ kz81: 9_800, tax81: 1_862 });
    });

    it("Soll: die Steuer bleibt beim Belegdatum, nachgetragenes Skonto mindert im Monat der Zahlung", async () => {
      await firma("soll", kontenrahmen);
      await abruf();
      expect(await monat("2025-11")).toMatchObject({ kz81: 20_000, tax81: 3_800 });
      expect(await monat("2025-12")).toBeUndefined();
      expect(await monat("2026-01")).toMatchObject({ kz81: -200, tax81: -38 });
    });
  });

  it("rechnet den Gesamtumsatz nach vereinnahmten Entgelten mit dem nachgetragenen Stand", async () => {
    const { gesamtumsatzForYear } = await import("../auswertungen/index.ts");
    konto.rechnung("1");
    konto.rechnung("2");
    konto.zahlen("Invoice", "2", { betrag: 119, datum: "2025-11-20" });
    await abruf();
    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
    konto.aufheben("Invoice", "2");
    await abruf();
    const belege = (await gesamtumsatzForYear(2025)).items.map((i) => ({ label: i.label, am: i.occurredOn, grund: i.uncertainty ?? null }));
    expect(belege).toEqual([{ label: expect.stringContaining("RE-1"), am: "2025-12-15", grund: null }]);
  });

  it("ändert einen übernommenen Posten nicht und nennt ihn im Abgleich", async () => {
    konto.rechnung("1");
    konto.beleg("2");
    konto.rechnung("3");
    await abruf();
    const uebernommen = await legacy.takeOverLegacyItem(actor, await idOf("invoice/1"), STICHTAG);
    await legacy.takeOverLegacyItem(actor, await idOf("invoice/3"), STICHTAG);
    const stand = async () => [await sql`select * from invoices order by id`, await sql`select * from journal_lines order by id`];
    const vorher = await stand();
    const hinweis = async () => (await archive.reconciliation()).years.find((y) => y.year === 2025)!.checks.find((c) => /übernommener Posten/.test(c.label));
    expect(await hinweis()).toBeUndefined();
    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
    // Nach dem Stichtag bezahlt: Diese Zahlung ordnet die Person in Haben zu, kein Widerspruch
    konto.zahlen("Invoice", "3", { betrag: 119, datum: "2026-01-15" });
    await abruf();
    expect(await stand()).toEqual(vorher);
    expect(await hinweis()).toMatchObject({ ok: false, detail: expect.stringMatching(/RE-1(?!.*RE-3).*31\.12\.2025|31\.12\.2025.*RE-1(?!.*RE-3)/) });
    expect(uebernommen.kind).toBe("invoice");
  });

  it("hält den Nachtrag im Änderungsprotokoll und im Jahresexport fest und lässt ihn nicht ändern", async () => {
    konto.rechnung("1");
    await abruf();
    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
    await abruf();
    const protokoll = await sql`select a.action, a.actor, a.new_value->>'status' as status from audit_log a
      join legacy_payment_states s on s.id::text = a.row_id where a.table_name = 'legacy_payment_states'`;
    expect(protokoll).toEqual([{ action: "INSERT", actor, status: "paid" }]);

    const { exportYear } = await import("./export.ts");
    const teile: Uint8Array[] = [];
    for await (const teil of exportYear(2025)) teile.push(teil);
    const zip = unzipSync(Buffer.concat(teile));
    const zeilen = new TextDecoder().decode(zip["lexoffice/zahlungsstand.csv"]!).trim().split(/\r?\n/);
    const [zuordnung] = await sql`select external_id from legacy_voucher_payments`;
    expect(zeilen).toHaveLength(2);
    expect(zeilen[1]).toMatch(new RegExp(`RE-1.*invoice/1.*paid.*0,00.*2025-12-15.*${zuordnung!.external_id}`));

    await expect(sql`update legacy_payment_states set status = 'open'`).rejects.toThrow();
    await expect(sql`delete from legacy_payment_states`).rejects.toThrow();
  });
});
