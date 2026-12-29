import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, exportDateien, STICHTAG, zahlungsstandTest } from "./test-sevdesk-zahlungsstand.ts";

/* Fälle aus den Prüfungen zu #2645: was ein Nachtrag zum Zahlungsstand übersehen, falsch rechnen oder zu weit sperren könnte */
describe.skipIf(!testDatabaseUrl)("Zahlungsstand aus einem späteren sevDesk-Abruf: Grenzfälle (Postgres)", { timeout: 30_000 }, () => {
  const { konto, haben, sql, abruf, idOf, offen, detail, nachtraege, uebernommenBezahlt } = zahlungsstandTest();
  const UNKLAR = { paymentHistoryIssue: expect.stringMatching(/Zahlungshistorie/) };

  // docs/sevdesk-zahlungen.md: Ein Stornopaar gilt nur ohne bekannte Zahlung als storniert
  it.each([
    ["gelingt sofort", false],
    ["scheitert zuerst", true],
  ])("wertet ein Stornopaar mit bekannter Zahlung nicht als storniert, Zahlungsabruf %s", async (_, erstFehler) => {
    konto.rechnung("1");
    await abruf();
    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-11-20" });
    konto.stornieren("1", "11", "2025-12-01");
    konto.rechnung("1", { status: "1000", paidAmount: 0, payDate: null });
    if (erstFehler) {
      konto.zustand.zuordnungenStatus = 500;
      await abruf();
      konto.zustand.zuordnungenStatus = 200;
    }
    await abruf();
    expect((await detail("invoice/1")).payment?.history).not.toBe("storno");
    const anzahl = (await nachtraege("invoice/1")).length;
    await abruf();
    expect(await nachtraege("invoice/1")).toHaveLength(anzahl);
  });

  // docs/sevdesk-zahlungen.md: Nennt sevDesk an der stornierten Rechnung einen Zahlungstag, ist das Paar unklar, auch wenn er stehen blieb
  it.each([
    ["ohne Zahlungstag storniert", null, { paymentHistoryIssue: null, payment: { status: "cancelled", openAmount: 0 } }],
    ["mit stehen gebliebenem Zahlungstag unklar", "2025-11-20T00:00:00+01:00", UNKLAR],
  ])("führt eine Rechnung nach aufgehobener Zahlung und Storno %s", async (_, payDate, erwartet) => {
    konto.rechnung("1");
    await abruf();
    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-11-20" });
    konto.aufheben("Invoice", "1");
    konto.stornieren("1", "11", "2025-12-01");
    konto.rechnung("1", { status: "1000", paidAmount: 0, payDate });
    await abruf();
    expect(await detail("invoice/1")).toMatchObject(erwartet);
  });

  // Beide Raten aufgehoben und neu gebucht, die erste mit anderem Tag: Summe und letztes Zahldatum bleiben gleich
  it.each([
    ["ganz bezahlt", 50, 69],
    ["teilweise bezahlt", 20, 30],
  ])("übernimmt eine berichtigte erste Rate, Rechnung %s", async (_, erste, zweite) => {
    konto.rechnung("1");
    await abruf();
    konto.zahlen("Invoice", "1", { betrag: erste, datum: "2025-12-20" });
    konto.zahlen("Invoice", "1", { betrag: zweite, datum: "2026-01-10" });
    await abruf();
    expect(await offen("invoice/1")).toMatchObject({ open: 11_900 - erste * 100, openKnown: true });
    konto.aufheben("Invoice", "1");
    konto.zahlen("Invoice", "1", { betrag: erste, datum: "2026-01-05" });
    konto.zahlen("Invoice", "1", { betrag: zweite, datum: "2026-01-10" });
    await abruf();
    expect(await offen("invoice/1")).toMatchObject({ open: 11_900, openKnown: true });
    await abruf();
    expect(await nachtraege("invoice/1")).toHaveLength(2);
  });

  it("sperrt den Beleg, wenn sevDesk dieselbe Zuordnung mit anderem Tag nennt: Die gespeicherte Zeile bleibt", async () => {
    konto.rechnung("1");
    await abruf();
    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
    await abruf();
    konto.zustand.verfremden = (body) => body.replaceAll("2025-12-15", "2026-01-15");
    await abruf();
    expect(await detail("invoice/1")).toMatchObject(UNKLAR);
    await abruf();
    expect(await nachtraege("invoice/1")).toHaveLength(2);
  });

  // sevDesk nennt bei Gutschriften kein paidAmount (gutschrift.json); ob es bei einer Teilerstattung ein payDate setzt, ist nicht belegt
  it.each([
    ["mit Zuordnung", false],
    ["ohne Nachweis", true],
  ])("sperrt eine teilweise erstattete Gutschrift, deren Betrag sevDesk nicht nennt, %s", async (_, ohneNachweis) => {
    const ohneBetrag = (status: string) => konto.gutschrift("1", { status, paidAmount: undefined, payDate: null });
    ohneBetrag("200");
    await abruf();
    expect(await detail("creditnote/1")).toMatchObject({ paymentHistoryIssue: null });
    konto.zahlen("CreditNote", "1", { betrag: 50, datum: "2025-12-20", ohneNachweis });
    ohneBetrag("750");
    await abruf();
    expect(await detail("creditnote/1")).toMatchObject(UNKLAR);
    expect(await offen("creditnote/1")).toMatchObject({ openKnown: false });
    await abruf();
    expect(await nachtraege("creditnote/1")).toHaveLength(1);
  });

  it("sperrt sie auch, wenn sie schon beim ersten Abruf teilweise erstattet war", async () => {
    konto.gutschrift("1", { status: "750", paidAmount: undefined, payDate: null });
    await abruf();
    expect(await detail("creditnote/1")).toMatchObject(UNKLAR);
  });

  // Archiviert sind 119 €; sevDesk führt inzwischen 238 € und davon einen Teil als bezahlt
  it.each([119, 50])("führt eine in sevDesk erhöhte, teilweise bezahlte Rechnung als unklar (%s € bezahlt)", async (betrag) => {
    konto.rechnung("1");
    await abruf();
    konto.rechnung("1", { sumNet: "200", sumTax: "38", sumGross: "238" });
    konto.zahlen("Invoice", "1", { betrag, datum: "2025-12-15" });
    await abruf();
    expect(await detail("invoice/1")).toMatchObject(UNKLAR);
    expect(await offen("invoice/1")).toMatchObject({ openKnown: false });
  });

  it("nennt den offenen Betrag einer Ausgabe-Gutschrift in zahlungsstand.csv mit demselben Vorzeichen wie ihren Betrag in belege.csv", async () => {
    konto.gutschrift("1", { bookingCategory: "PROVISION" });
    await abruf();
    konto.zahlen("CreditNote", "1", { betrag: 50, datum: "2025-12-20" });
    await abruf();
    expect((await detail("creditnote/1")).payment!.openAmount).toBe(6_900);
    const zeilen = await exportDateien();
    const spalte = (datei: string, name: string) => {
      const [kopf, zeile] = zeilen(datei).map((z) => z.split(";"));
      return zeile![kopf!.indexOf(name)];
    };
    expect(spalte("lexoffice/belege.csv", "Brutto")).toBe("119,00");
    expect(spalte("lexoffice/zahlungsstand.csv", "Offen")).toBe("69,00");
  });

  describe("übernommene Rechnung", () => {
    // Zu ihr zählen im Gesamtumsatz nur Archivzahlungen bis zum Stichtag; danach zählt die Zahlung in Haben
    it("macht den Gesamtumsatz nach dem Stichtag nicht unsicher, wenn sevDesk sie ohne Nachweis als bezahlt führt", async () => {
      const { gesamtumsatzForYear } = await import("../auswertungen/index.ts");
      const jahr = async (year: number) => (await gesamtumsatzForYear(year)).items.map((i) => ({ label: i.label, grund: i.uncertainty }));
      konto.rechnung("1");
      await abruf();
      await haben.takeOverLegacyItem(actor, await idOf("invoice/1"), STICHTAG);
      konto.zahlen("Invoice", "1", { betrag: 119, datum: "2026-01-20", ohneNachweis: true });
      await abruf();
      expect(await jahr(2026)).toEqual([]);
      expect(await jahr(2025)).toMatchObject([{ label: "RE-1", grund: expect.stringMatching(/Zahlungshistorie/) }]);
    });

    it("nennt der Abgleich nach ihrer Stornorechnung nicht mehr", async () => {
      const { cancelInvoice } = await import("../rechnungen/index.ts");
      konto.rechnung("1");
      await abruf();
      const { id } = await haben.takeOverLegacyItem(actor, await idOf("invoice/1"), STICHTAG);
      konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
      await abruf();
      expect(await uebernommenBezahlt()).toMatchObject({ ok: false });
      await cancelInvoice(actor, id, "2026-01-10");
      expect(await uebernommenBezahlt()).toBeUndefined();
    });
  });

  // PostgreSQL nimmt höchstens 65.534 Parameter je Anweisung; eine Zahlungszeile braucht 10
  it("trägt für 6.600 inzwischen bezahlte Belege den Zahlungsstand nach", { timeout: 60_000 }, async () => {
    const { importSevdeskPayments } = await import("./sevdesk-payments.ts");
    const nummern = Array.from({ length: 6_600 }, (_, i) => String(i + 1));
    const bookingDate = "2025-12-15T00:00:00+01:00";
    const create = new Date(Date.now() - 1_000).toISOString();
    const [lauf] = await sql`insert into lexoffice_imports (source, status, progress) values ('sevdesk', 'fertig', '{}') returning id`;
    await sql`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, number, date, status, contact_name, net, tax, gross, taxes, categories, payment, raw)
      select 'invoice/' || g, 'sevdesk', ${lauf!.id}, 'invoice', 'einnahme', 'RE-' || g, '2025-11-10', 'open', 'Kunde', 10000, 1900, 11900,
      '[{"rate":1900,"net":10000,"tax":1900}]'::jsonb, '[]'::jsonb, '{"status":"open","openAmount":11900,"paidDate":null,"items":[]}'::jsonb,
      '{"status":"200","paidAmount":0,"payDate":null,"sumGross":"119"}'::jsonb from generate_series(1, ${nummern.length}) g`;
    const client = {
      async *checkAccountTransactionLogs() {
        for (const id of nummern)
          yield { id: `z${id}`, objectName: "CheckAccountTransactionLog", create, amountPaid: 119, bookingDate, object: { id, objectName: "Invoice" } };
      },
      async *checkAccounts() {},
      async *accountingCorrections() {},
      async *statusLogs() {},
    } as unknown as Parameters<typeof importSevdeskPayments>[2];
    const progress = { failed: [] } as unknown as Parameters<typeof importSevdeskPayments>[3];
    const raw = new Map(nummern.map((id) => [`invoice/${id}`, { id, status: "1000", paidAmount: 119, payDate: bookingDate, sumGross: "119" }]));
    await importSevdeskPayments(actor, lauf!.id as string, client, progress, new AbortController().signal, { asOf: new Date(), backup: false, raw });
    expect(progress.failed).toEqual([]);
    expect(await sql`select count(*)::int as n from legacy_payment_states`).toEqual([{ n: nummern.length }]);
  });
});
