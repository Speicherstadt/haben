import { describe, expect, it } from "vitest";
import { leeren, testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, rechnung, umgebung, umsatz, type Umgebung } from "../auswertungen/test-korrektur-ausbuchung.ts";

/*
 * Eigenes Sachkonto je Bankkonto (#1853), auch für Zahlungsdienstleister statt des Verrechnungskontos (#1852): wählen beim
 * Anlegen und bis zur ersten Buchung, danach fest (Server und Trigger bank_accounts_geldkonto_fest). Zahlungen,
 * Direktbuchungen und Geldtransit buchen auf das Sachkonto des Kontos; der Abgleich mit dem Kontoauszug zählt es.
 */

async function buchungen(u: Umgebung) {
  return u.sql<{ account: string; debit: number; credit: number }[]>`
    select l.account, l.debit, l.credit from journal_lines l join journal_entries e on e.id = l.entry_id
     where e.source_type = 'allocation' order by l.account, l.debit`;
}

async function sachkontoSetzen(u: Umgebung, bankLedgerIndex: number | null) {
  await u.bank.updateAccount(actor, { id: u.kontoId, name: "Geschäftskonto", purpose: "geschaeft", bankLedgerIndex });
}

describe.skipIf(!testDatabaseUrl)("Sachkonto je Bankkonto (Postgres, #1853)", () => {
  const u = umgebung();

  it("SKR03, Ist: Zahlung einer Rechnung auf 1201, danach ist das Sachkonto fest", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    await sachkontoSetzen(u, 1);
    const invoice = await rechnung(u, [{ netto: 100_000, satz: 1900 }]);
    const zahlung = await umsatz(u, 119_000);
    await u.bank.allocate(actor, { kind: "invoice", transactionId: zahlung, invoiceId: invoice.id, amount: 119_000 });

    const zeilen = await buchungen(u);
    expect(zeilen).toContainEqual({ account: "1201", debit: 119_000, credit: 0 });
    expect(zeilen.some((z) => z.account === "1200")).toBe(false);

    const [konto] = await u.bank.listAccounts();
    expect(konto?.geldkontoFest).toBe(true);
    await expect(sachkontoSetzen(u, null)).rejects.toThrow(/solange kein Umsatz des Kontos zugeordnet ist/);
    // Name und Zweck bleiben änderbar, das Sachkonto bleibt
    await u.bank.updateAccount(actor, { id: u.kontoId, name: "Girokonto", purpose: "steuer" });
    const [nachher] = await u.sql`select name, bank_ledger_index from bank_accounts where id = ${u.kontoId}`;
    expect(nachher).toEqual({ name: "Girokonto", bank_ledger_index: 1 });
    // Auch an der Anwendung vorbei lehnt die Datenbank ab
    await expect(u.sql`update bank_accounts set bank_ledger_index = 2 where id = ${u.kontoId}`).rejects.toThrow(/das Sachkonto ist fest/);
  });

  it("SKR04, Soll: Bankgebühr auf 1802", async () => {
    await firma(u, { kontenrahmen: "SKR04", versteuerung: "soll" });
    await sachkontoSetzen(u, 2);
    await u.bank.allocate(actor, { kind: "gebuehren", transactionId: await umsatz(u, -500), amount: -500 });
    expect((await buchungen(u)).find((z) => z.credit === 500)?.account).toBe("1802");
  });

  it("Geldtransit zwischen 1201 und der Bank 1200 bucht beide Seiten auf ihr Sachkonto", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
    await sachkontoSetzen(u, 1);
    const tagesgeld = await u.bank.createAccount(actor, { name: "Tagesgeld", iban: "DE02120300000000202051", purpose: "ruecklage" });
    const ab = await umsatz(u, -50_000);
    const [imp] = await u.sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${tagesgeld.id}, 'tagesgeld.csv', ${"b".repeat(64)}, 'swan', 1, 0) returning id`;
    // Der Eingang nennt das Geschäftskonto als Gegenkonto
    const [an] = await u.sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, counterparty_iban, dedup_hash)
      values (${tagesgeld.id}, ${imp!.id}, '2026-10-01', 50000, 'Testfirma', 'DE89370400440532013000', 'tagesgeld') returning id`;
    await u.bank.allocateTransfer(actor, { transactionId: ab, counterpartId: an!.id });
    const zeilen = await buchungen(u);
    expect(zeilen).toContainEqual({ account: "1201", debit: 0, credit: 50_000 });
    expect(zeilen).toContainEqual({ account: "1200", debit: 50_000, credit: 0 });
  });

  it("Abgleich mit dem Kontoauszug zählt die Zahlungen auf dem Sachkonto des Kontos", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
    await sachkontoSetzen(u, 3);
    // Auszug mit Salden: 100,00 € Anfang, 5,00 € Gebühr, 95,00 € Ende
    const [imp] =
      await u.sql`insert into bank_imports (bank_account_id, filename, sha256, format, period_from, period_to, opening_balance, closing_balance, added, skipped)
      values (${u.kontoId}, 'auszug.xml', ${"d".repeat(64)}, 'camt', '2026-10-01', '2026-10-31', 10000, 9500, 1, 0) returning id`;
    const [gebuehr] = await u.sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, dedup_hash)
      values (${u.kontoId}, ${imp!.id}, '2026-10-05', -500, 'gebuehr') returning id`;
    await u.bank.allocate(actor, { kind: "gebuehren", transactionId: gebuehr!.id, amount: -500 });
    const abgleich = await import("../auswertungen/abgleich-bank.ts");
    expect(await abgleich.bankZeilen()).toEqual([]);
  });

  it("ein Sachkonto gehört zu einem Konto; ein privates Konto hat keins", async () => {
    await sachkontoSetzen(u, 5);
    await expect(u.bank.createAccount(actor, { name: "Zweitkonto", iban: "DE02120300000000202051", bankLedgerIndex: 5 })).rejects.toThrow(
      "Auf das Sachkonto 1205 bucht schon das Konto „Geschäftskonto“.",
    );
    await expect(u.bank.createAccount(actor, { name: "Privat", iban: "DE02120300000000202051", purpose: "privat", bankLedgerIndex: 6 })).rejects.toThrow(
      /privates Konto/,
    );
    // Wird ein Konto vor der ersten Buchung privat, fällt sein Sachkonto weg
    await u.bank.updateAccount(actor, { id: u.kontoId, name: "Geschäftskonto", purpose: "privat" });
    const [konto] = await u.sql`select bank_ledger_index from bank_accounts where id = ${u.kontoId}`;
    expect(konto?.bank_ledger_index).toBeNull();
  });

  it("1289 bzw. 1889 ist reserviert (DATEV „R“): Server und Datenbank lehnen den Abstand 89 ab", async () => {
    await expect(sachkontoSetzen(u, 89)).rejects.toThrow();
    await expect(u.sql`update bank_accounts set bank_ledger_index = 89 where id = ${u.kontoId}`).rejects.toThrow(/bank_accounts_bank_ledger/);
    await sachkontoSetzen(u, 88);
  });

  it("zwei Konten gleichzeitig auf dasselbe Sachkonto: eins bekommt es, das andere die Meldung", async () => {
    for (let i = 0; i < 10; i++) {
      await u.sql`delete from bank_accounts where id <> ${u.kontoId}`;
      const ergebnisse = await Promise.allSettled(
        ["DE02120300000000202051", "DE75512108001245126199"].map((iban, n) => u.bank.createAccount(actor, { name: `Konto ${n}`, iban, bankLedgerIndex: 8 })),
      );
      expect(
        ergebnisse.filter((e) => e.status === "fulfilled"),
        `Durchlauf ${i}`,
      ).toHaveLength(1);
      const fehler = ergebnisse.find((e) => e.status === "rejected") as PromiseRejectedResult;
      expect(String(fehler.reason), `Durchlauf ${i}`).toMatch(/Auf das Sachkonto 1208 bucht schon das Konto „Konto [01]“\./);
    }
  });

  it("ein Anfangsbestand aus einem Umzug macht das Sachkonto fest wie eine Buchung", async () => {
    await sachkontoSetzen(u, 2);
    await u.sql`insert into bank_opening_balances (bank_account_id, cutoff, amount, kind, source, decided_by)
      values (${u.kontoId}, '2025-12-31', 10000, 'set', 'sevdesk', 'test')`;
    const [konto] = await u.bank.listAccounts();
    expect(konto?.geldkontoFest).toBe(true);
    await expect(sachkontoSetzen(u, 3)).rejects.toThrow(/keinen Anfangsbestand hat/);
  });

  it("ein gebuchtes Konto mit eigenem Sachkonto wird nicht privat; die Meldung nennt den Zweck", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
    await sachkontoSetzen(u, 1);
    await u.bank.allocate(actor, { kind: "gebuehren", transactionId: await umsatz(u, -500), amount: -500 });
    await expect(u.bank.updateAccount(actor, { id: u.kontoId, name: "Geschäftskonto", purpose: "privat" })).rejects.toThrow(
      "Ein Konto mit eigenem Sachkonto wird nach der ersten Buchung nicht mehr privat: Seine Buchungen stehen auf 1201.",
    );
  });

  it("Zahlungsdienstleister: Bank-Sachkonto statt Verrechnungskonto, vor der ersten Buchung umstellbar", async () => {
    const paypal = await u.bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal", bankLedgerIndex: 4 });
    expect([paypal.ledgerIndex, paypal.bankLedgerIndex]).toEqual([null, 4]);
    // Zurück auf das Verrechnungskonto: bekommt das erste freie
    await u.bank.updateAccount(actor, { id: paypal.id, name: "PayPal", bankLedgerIndex: null });
    const [verrechnung] = await u.sql`select ledger_index, bank_ledger_index from bank_accounts where id = ${paypal.id}`;
    expect(verrechnung).toEqual({ ledger_index: 1, bank_ledger_index: null });
    // Wieder auf ein Bankkonto: das Verrechnungskonto wird frei
    await u.bank.updateAccount(actor, { id: paypal.id, name: "PayPal", bankLedgerIndex: 4 });
    const stripe = await u.bank.createProviderAccount(actor, { name: "Stripe", provider: "stripe" });
    expect(stripe.ledgerIndex).toBe(1);
  });

  it("Zahlungsdienstleister auf 1204: Gebühr bucht auf 1204 statt auf 1361", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
    const paypal = await u.bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal", bankLedgerIndex: 4 });
    const [imp] = await u.sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${paypal.id}, 'paypal.csv', ${"c".repeat(64)}, 'paypal', 1, 0) returning id`;
    const [gebuehr] = await u.sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, dedup_hash)
      values (${paypal.id}, ${imp!.id}, '2026-10-01', -35, 'PayPal', 'paypal-gebuehr') returning id`;
    await u.bank.allocate(actor, { kind: "gebuehren", transactionId: gebuehr!.id, amount: -35 });
    const zeilen = await buchungen(u);
    expect(zeilen).toContainEqual({ account: "1204", debit: 0, credit: 35 });
    expect(zeilen.some((z) => z.account === "1361")).toBe(false);
  });

  it("Zahlungsdienstleister mit Verrechnungskonto: nach der ersten Buchung lehnt auch die Datenbank ein anderes ab", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
    const paypal = await u.bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
    expect(paypal.ledgerIndex).toBe(1);
    const [imp] = await u.sql`insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
      values (${paypal.id}, 'paypal.csv', ${"e".repeat(64)}, 'paypal', 1, 0) returning id`;
    const [gebuehr] = await u.sql`insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, dedup_hash)
      values (${paypal.id}, ${imp!.id}, '2026-10-01', -35, 'PayPal', 'paypal-gebuehr-fest') returning id`;
    await u.bank.allocate(actor, { kind: "gebuehren", transactionId: gebuehr!.id, amount: -35 });
    expect((await buchungen(u)).find((z) => z.credit === 35)?.account).toBe("1361");
    // An der Anwendung vorbei: Die Gebühr steht auf 1361, das Verrechnungskonto bleibt (Trigger bank_accounts_geldkonto_fest)
    await expect(u.sql`update bank_accounts set ledger_index = 2 where id = ${paypal.id}`).rejects.toThrow(/das Sachkonto ist fest/);
  });

  it("Änderung des Sachkontos und gleichzeitige Zuordnung: nie gebucht auf dem alten und danach geändert", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
    // Die alte Sperre (ein Schritt) buchte in etwa jedem dritten Lauf von sechs Durchläufen auf das alte Sachkonto
    for (let i = 0; i < 20; i++) {
      await leeren(u.sql)`truncate journal_lines, journal_entries, allocations cascade`;
      await u.sql`update bank_accounts set bank_ledger_index = null where id = ${u.kontoId}`;
      const id = await umsatz(u, -500);
      const [aenderung, zuordnung] = await Promise.allSettled([
        sachkontoSetzen(u, 7),
        u.bank.allocate(actor, { kind: "gebuehren", transactionId: id, amount: -500 }),
      ]);
      expect(zuordnung.status, `Durchlauf ${i}`).toBe("fulfilled");
      const [konto] = await u.sql`select bank_ledger_index from bank_accounts where id = ${u.kontoId}`;
      const gebucht = (await buchungen(u)).find((z) => z.credit === 500)?.account;
      // Die Buchung steht immer auf dem Sachkonto, das das Konto danach hat
      expect(gebucht, `Durchlauf ${i}: ${aenderung.status}`).toBe(konto?.bank_ledger_index === 7 ? "1207" : "1200");
    }
  });
});
