import { expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Saldo eines Zahlungsdienstleisters mit Anfangsbestand (#2503): Ohne ihn ist der Saldo die Summe der importierten
 * Umsätze seit dem ersten, mit ihm der Anfangsbestand am Ende des Stichtags plus die Umsätze danach. Bestätigte
 * Dubletten zählen nie. Beträge und Namen erfunden.
 *
 * Gegenrechnung mit den Umsätzen unten (in Cent, MEMO-3 ist die Dublette von ZAHLUNG-3):
 * - ohne Anfangsbestand: 500 + 2.000 − 4.200 − 4.200 = −5.900; ohne die Dublette 500 + 2.000 − 4.200 = −1.700
 * - 0 zum 30.09.: 0 + 500 + 2.000 − 4.200 = −1.700 (alle Umsätze liegen nach dem Stichtag)
 * - 12.000 zum 01.10.: 12.000 + 2.000 − 4.200 = 9.800 (ZAHLUNG-1 vom 01.10. steckt schon im Stand)
 */

const paypalCsv = new TextEncoder().encode(
  [
    "Date,Name,Type,Status,Currency,Gross,Fee,Net,Transaction ID",
    "2026-10-01,Kundin A,Express Checkout Payment,Completed,EUR,5.00,0.00,5.00,ZAHLUNG-1",
    "2026-10-05,Kunde B,Express Checkout Payment,Completed,EUR,20.00,0.00,20.00,ZAHLUNG-2",
    "2026-10-06,Testshop,General Authorization,Completed,EUR,-42.00,0.00,-42.00,MEMO-3",
    "2026-10-06,Testshop,Express Checkout Payment,Completed,EUR,-42.00,0.00,-42.00,ZAHLUNG-3",
  ].join("\n"),
);

it.skipIf(!testDatabaseUrl)(
  "rechnet den Saldo eines Dienstleisters aus Anfangsbestand und Umsätzen nach dem Stichtag",
  async () => {
    const sql = await setupTestDb();
    try {
      const bank = await import("./index.ts");
      const { markiereManuelleDublette } = await import("./duplicate-review.ts");
      const actor = "test-user";
      const konto = await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
      await bank.importStatement(actor, { bytes: paypalCsv, filename: "paypal.csv" }, konto.id);
      const festlegen = (stichtag: string, betrag: number) => bank.updateAccount(actor, { id: konto.id, name: "PayPal", anfangsbestand: { stichtag, betrag } });
      const saldo = async () => {
        const a = (await bank.listAccounts()).find(({ id }) => id === konto.id)!;
        return { saldo: a.providerBalance, anfangsbestand: a.providerOpening, seit: a.providerBalanceSince };
      };

      // Ohne Anfangsbestand: Summe aller Umsätze, seit dem ersten
      expect(await saldo()).toEqual({ saldo: 500 + 2_000 - 4_200 - 4_200, anfangsbestand: null, seit: "2026-10-01" });

      // Die bestätigte Dublette zählt nicht, mit und ohne Anfangsbestand
      const [memo] = await sql<{ id: string }[]>`select id from bank_transactions where bank_reference = 'MEMO-3'`;
      const [zahlung] = await sql<{ id: string }[]>`select id from bank_transactions where bank_reference = 'ZAHLUNG-3'`;
      await markiereManuelleDublette(actor, { transactionId: memo!.id, originalId: zahlung!.id, requestId: crypto.randomUUID() });
      expect(await saldo()).toEqual({ saldo: 500 + 2_000 - 4_200, anfangsbestand: null, seit: "2026-10-01" });

      // Anfangsbestand 0 vor dem ersten Umsatz: wie ohne, nur steht nicht mehr „seit“ daneben
      await festlegen("2026-09-30", 0);
      expect(await saldo()).toEqual({ saldo: 0 + 500 + 2_000 - 4_200, anfangsbestand: { betrag: 0, stichtag: "2026-09-30" }, seit: null });

      // Der Stand gilt am Ende des Stichtags: Der Umsatz an dem Tag steckt schon darin
      await festlegen("2026-10-01", 12_000);
      expect(await saldo()).toEqual({ saldo: 12_000 + 2_000 - 4_200, anfangsbestand: { betrag: 12_000, stichtag: "2026-10-01" }, seit: null });
      // Speichern ohne Änderung, etwa nur des Namens, legt keine weitere Zeile an
      await festlegen("2026-10-01", 12_000);
      const eintraege = await sql`select kind, source, note, decided_by, suggested from bank_opening_balances order by created_at`;
      expect(eintraege).toHaveLength(2);
      expect(eintraege[1]).toEqual({ kind: "set", source: "eingabe", note: null, decided_by: actor, suggested: null });
      expect(await sql`select count(*)::int as n from audit_log where table_name = 'bank_opening_balances'`).toEqual([{ n: 2 }]);
    } finally {
      await sql.end();
    }
  },
  30_000,
);

/** Ein Auszug mit Salden ohne Umsätze, wie ihn CAMT.053 oder MT940 liefern */
const auszugMitSalden = (sql: Awaited<ReturnType<typeof setupTestDb>>, konto: string, stand: number) =>
  sql`insert into bank_imports (bank_account_id, filename, sha256, format, period_from, period_to, opening_balance, closing_balance, added, skipped)
    values (${konto}, 'auszug.xml', ${crypto.randomUUID()}, 'camt', '2026-10-01', '2026-10-31', ${stand}, ${stand}, 1, 0)`;

it.skipIf(!testDatabaseUrl)(
  "nimmt einen Anfangsbestand nicht für ein Konto mit Salden im Auszug, ein Privatkonto oder die Zukunft",
  async () => {
    const sql = await setupTestDb();
    try {
      const bank = await import("./index.ts");
      const actor = "test-user";
      const anfangsbestand = { stichtag: "2026-09-30", betrag: 100 };
      const abgelehnt = "Einen Anfangsbestand gibt es nur ohne Kontoauszug mit Salden und nicht beim Privatkonto.";
      const giro = await bank.createAccount(actor, { name: "Giro", iban: "DE02120300000000202051" });
      await auszugMitSalden(sql, giro.id, 5_000);
      await expect(bank.updateAccount(actor, { id: giro.id, name: "Giro", anfangsbestand })).rejects.toThrow(abgelehnt);
      const privat = await bank.createAccount(actor, { name: "Privat", iban: "DE89370400440532013000", purpose: "privat" });
      await expect(bank.updateAccount(actor, { id: privat.id, name: "Privat", anfangsbestand })).rejects.toThrow(abgelehnt);
      const paypal = await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
      await expect(bank.updateAccount(actor, { id: paypal.id, name: "PayPal", anfangsbestand: { stichtag: "2999-01-01", betrag: 100 } })).rejects.toThrow(
        "Der Stichtag liegt in der Zukunft.",
      );
      // Der Zweck desselben Speicherns zählt: Ein Konto, das dabei privat wird, bekommt keinen
      const wirdPrivat = await bank.createAccount(actor, { name: "Wird privat", iban: "DE75512108001245126199" });
      await expect(bank.updateAccount(actor, { id: wirdPrivat.id, name: "Wird privat", purpose: "privat", anfangsbestand })).rejects.toThrow(abgelehnt);
      const fremd = await bank.createAccount(actor, { name: "Fremd", iban: "DE27100777770209299700" });
      await bank.excludeAccount(actor, fremd.id);
      await expect(bank.updateAccount(actor, { id: fremd.id, name: "Fremd", anfangsbestand })).rejects.toThrow(
        "Ein ausgeschlossenes Konto bekommt keinen Anfangsbestand.",
      );
      expect(await sql`select count(*)::int as n from bank_opening_balances`).toEqual([{ n: 0 }]);
      // Ein Privatkonto, das im selben Speichern Geschäftskonto wird, bekommt ihn
      await bank.updateAccount(actor, { id: privat.id, name: "Privat", purpose: "geschaeft", anfangsbestand });
      expect((await bank.listAccounts()).find(({ id }) => id === privat.id)).toMatchObject({ providerBalance: 100, anfangsbestandMoeglich: true });
      // Ein leeres Konto mit Anfangsbestand hat einen Saldo, ohne „seit“
      await bank.updateAccount(actor, { id: paypal.id, name: "PayPal", anfangsbestand: { stichtag: "2026-09-30", betrag: -250 } });
      expect((await bank.listAccounts()).find(({ id }) => id === paypal.id)).toMatchObject({
        providerBalance: -250,
        providerOpening: { betrag: -250, stichtag: "2026-09-30" },
        providerBalanceSince: null,
        anfangsbestandMoeglich: true,
      });
      // Mit Salden im Auszug gilt der Saldo der Bank
      expect((await bank.listAccounts()).find(({ id }) => id === giro.id)).toMatchObject({
        providerBalance: null,
        providerOpening: null,
        anfangsbestandMoeglich: false,
      });
    } finally {
      await sql.end();
    }
  },
  30_000,
);

/*
 * Bankkonto ohne Kontoauszug mit Salden (#2735), Umsätze von Hand: 2026-10-02 +300,00, 2026-10-05 −49,90.
 * - ohne Anfangsbestand: kein Saldo, vorgeschlagen ist der Tag vor dem ersten Umsatz
 * - 1.000,00 zum 01.10.: 100.000 + 30.000 − 4.990 = 125.010
 * - 1.000,00 zum 02.10.: 100.000 − 4.990 = 95.010 (der Umsatz vom 02.10. steckt schon im Stand)
 */
it.skipIf(!testDatabaseUrl)(
  "rechnet den Saldo eines Bankkontos ohne Salden im Auszug aus Anfangsbestand und Umsätzen von Hand",
  async () => {
    const sql = await setupTestDb();
    try {
      const bank = await import("./index.ts");
      const { umsatzEintragen } = await import("./von-hand.ts");
      const { kontostaende } = await import("../liquiditaet/konten.ts");
      const { bankZeilen } = await import("../auswertungen/abgleich-bank.ts");
      const actor = "test-user";
      const giro = await bank.createAccount(actor, { name: "Giro", iban: "DE02120300000000202051" });
      const eintragen = (bookingDate: string, amount: number) =>
        umsatzEintragen(actor, { id: crypto.randomUUID(), bankAccountId: giro.id, bookingDate, amount, counterpartyName: "Büromarkt Nord" });
      await eintragen("2026-10-02", 30_000);
      await eintragen("2026-10-05", -4_990);
      const konto = async () => (await bank.listAccounts()).find(({ id }) => id === giro.id)!;
      const festlegen = (stichtag: string, betrag: number) => bank.updateAccount(actor, { id: giro.id, name: "Giro", anfangsbestand: { stichtag, betrag } });

      expect(await konto()).toMatchObject({
        providerBalance: null,
        providerOpening: null,
        providerBalanceSince: null,
        anfangsbestandMoeglich: true,
        stichtagVorschlag: "2026-10-01",
      });
      expect((await kontostaende("2026-10-06")).konten[0]).toMatchObject({ stand: null, seit: null });

      await festlegen("2026-10-01", 100_000);
      expect(await konto()).toMatchObject({
        providerBalance: 125_010,
        providerOpening: { betrag: 100_000, stichtag: "2026-10-01" },
        providerBalanceSince: null,
      });
      expect(await kontostaende("2026-10-06")).toMatchObject({ bestand: 125_010, bekannt: true, konten: [{ stand: 125_010, seit: null }] });
      await festlegen("2026-10-02", 100_000);
      expect((await konto()).providerBalance).toBe(95_010);
      // Haben bucht nichts, und der Abgleich im Journal kennt nur Konten mit Salden im Auszug
      expect(await sql`select count(*)::int as n from journal_entries`).toEqual([{ n: 0 }]);
      expect(await bankZeilen()).toEqual([]);

      // Ein beim Umzug aus sevDesk bestätigter Stand gilt ebenso, der jüngste Eintrag zählt: 50.000 − 4.990 = 45.010
      await sql`insert into bank_opening_balances (bank_account_id, cutoff, amount, kind, suggested, source, decided_by)
        values (${giro.id}, '2026-10-02', 50000, 'confirmed', 50000, 'sevdesk', ${actor})`;
      expect(await konto()).toMatchObject({ providerBalance: 45_010, providerOpening: { betrag: 50_000, stichtag: "2026-10-02" } });

      // Sobald ein Auszug Salden nennt, gilt dessen Endsaldo; der Anfangsbestand bleibt als Nachweis stehen
      await auszugMitSalden(sql, giro.id, 45_010);
      expect(await konto()).toMatchObject({ providerBalance: null, anfangsbestandMoeglich: false, lastImport: { closingBalance: 45_010 } });
    } finally {
      await sql.end();
    }
  },
  30_000,
);

it.skipIf(!testDatabaseUrl)(
  "speichert einen geänderten Stichtag auch bei gleichem Betrag",
  async () => {
    const sql = await setupTestDb();
    try {
      const bank = await import("./index.ts");
      const actor = "test-user";
      const konto = await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
      await bank.importStatement(actor, { bytes: paypalCsv, filename: "paypal.csv" }, konto.id);
      const festlegen = (stichtag: string) => bank.updateAccount(actor, { id: konto.id, name: "PayPal", anfangsbestand: { stichtag, betrag: 12_000 } });
      await festlegen("2026-09-30");
      // Ohne bestätigte Dublette zählen beide −42,00: 12.000 + 500 + 2.000 − 4.200 − 4.200 = 6.100
      expect((await bank.listAccounts()).find(({ id }) => id === konto.id)!.providerBalance).toBe(12_000 + 500 + 2_000 - 4_200 - 4_200);
      // Nur der Stichtag ändert sich: Die Zahlung vom 01.10. steckt jetzt im Anfangsbestand und zählt nicht mehr dazu
      await festlegen("2026-10-01");
      const paypal = (await bank.listAccounts()).find(({ id }) => id === konto.id)!;
      expect(paypal.providerOpening).toEqual({ betrag: 12_000, stichtag: "2026-10-01" });
      expect(paypal.providerBalance).toBe(12_000 + 2_000 - 4_200 - 4_200);
      expect(await sql`select cutoff::text from bank_opening_balances order by created_at`).toEqual([{ cutoff: "2026-09-30" }, { cutoff: "2026-10-01" }]);
    } finally {
      await sql.end();
    }
  },
  30_000,
);

it.skipIf(!testDatabaseUrl)(
  "nimmt Sachkonto und ersten Anfangsbestand in einem Speichern, danach ist das Sachkonto fest",
  async () => {
    const sql = await setupTestDb();
    try {
      const bank = await import("./index.ts");
      const actor = "test-user";
      const konto = await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
      // Der Dialog schickt beides zugleich: Das Sachkonto (#1853) gilt noch, der Anfangsbestand macht es danach fest
      await bank.updateAccount(actor, { id: konto.id, name: "PayPal", bankLedgerIndex: 7, anfangsbestand: { stichtag: "2026-09-30", betrag: 500 } });
      expect(await sql`select ledger_index, bank_ledger_index from bank_accounts where id = ${konto.id}`).toEqual([
        { ledger_index: null, bank_ledger_index: 7 },
      ]);
      expect((await bank.listAccounts()).find(({ id }) => id === konto.id)).toMatchObject({ providerBalance: 500, geldkontoFest: true });
      await expect(bank.updateAccount(actor, { id: konto.id, name: "PayPal", bankLedgerIndex: 8 })).rejects.toThrow("Das Sachkonto lässt sich nur ändern");
    } finally {
      await sql.end();
    }
  },
  30_000,
);
