import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, rechnung, umgebung, umsatz, type Umgebung } from "../auswertungen/test-korrektur-ausbuchung.ts";

/*
 * Firmenkreditkarte (#2615): anlegen ohne IBAN, mit eigenem Verrechnungskonto (SKR03 1361 …, SKR04 1461 …) oder auf der
 * Kreditkartenabrechnung (1730 bzw. 3610, DATEV-Kontenrahmen 2026, Art.-Nr. 11174 S. 10 und 11175 S. 12). Umsätze buchen auf
 * dieses Konto, die Sammelabbuchung läuft über den Geldtransit, und das Geldkonto ist nach der ersten Buchung fest.
 */

const IBAN = "DE02120300000000202051";

const karte = (u: Umgebung, extra: Record<string, unknown> = {}) => u.bank.createAccount(actor, { name: "Firmenkarte", purpose: "kreditkarte", ...extra });

/** Umsatz auf der Karte, wie aus einem CSV-Import */
async function kartenumsatz(u: Umgebung, konto: string, betrag: number, datum: string, gegenIban: string | null = null): Promise<string> {
  u.zaehler += 1;
  const [import_] = await u.sql`
    insert into bank_imports (bank_account_id, filename, sha256, format, added, skipped)
    values (${konto}, ${`karte${u.zaehler}.csv`}, ${String(u.zaehler).padStart(64, "c")}, 'csv-zuordnung', 1, 0) returning id`;
  const [zeile] = await u.sql`
    insert into bank_transactions (bank_account_id, import_id, booking_date, amount, counterparty_name, counterparty_iban, dedup_hash)
    values (${konto}, ${import_!.id}, ${datum}, ${betrag}, 'Telefonladen', ${gegenIban}, ${`k${u.zaehler}`}) returning id`;
  return zeile!.id as string;
}

async function zeilen(u: Umgebung) {
  return u.sql<{ date: string; account: string; debit: number; credit: number }[]>`
    select e.date::text as date, l.account, l.debit, l.credit from journal_lines l join journal_entries e on e.id = l.entry_id
     where e.source_type = 'allocation' order by e.date, l.account, l.debit`;
}

const gewinn = async (u: Umgebung, jahr: number) => (await u.reports.euerForYear(jahr)).gewinn;

describe.skipIf(!testDatabaseUrl)("Kreditkarte (Postgres, #2615)", () => {
  const u = umgebung();

  it("braucht keine IBAN und bekommt ein eigenes Verrechnungskonto oder die Kreditkartenabrechnung für eine Karte", async () => {
    const eins = await karte(u, { cardLast4: "1234" });
    expect([eins.iban, eins.ledgerIndex, eins.cardClearingAccount, eins.cardLast4]).toEqual([null, 1, false, "1234"]);
    const zwei = await karte(u, { name: "Zweite", cardClearingAccount: true });
    expect([zwei.ledgerIndex, zwei.cardClearingAccount, zwei.cardLast4]).toEqual([null, true, null]);
    await expect(karte(u, { name: "Dritte", cardClearingAccount: true })).rejects.toThrow(
      "Auf die Kreditkartenabrechnung 1730 bucht schon das Konto „Zweite“.",
    );
    const drei = await karte(u, { name: "Dritte" });
    expect(drei.ledgerIndex).toBe(2);
  });

  it("die anderen Zwecke brauchen weiter eine IBAN; die Karte nimmt kein Bank-Sachkonto und höchstens vier Ziffern", async () => {
    await expect(u.bank.createAccount(actor, { name: "Ohne", purpose: "geschaeft" })).rejects.toThrow(/IBAN ist ungültig/);
    await expect(karte(u, { bankLedgerIndex: 3 })).rejects.toThrow(/nicht auf ein Bank-Sachkonto/);
    await expect(karte(u, { cardLast4: "12345" })).rejects.toThrow(/letzten vier Ziffern/);
    await expect(u.bank.createAccount(actor, { name: "Konto", iban: IBAN, cardClearingAccount: true })).rejects.toThrow(/Zweck „Kreditkarte“/);
    // Die Datenbank lehnt dasselbe an der Anwendung vorbei ab
    await expect(u.sql`insert into bank_accounts (name, purpose) values ('x', 'kreditkarte')`).rejects.toThrow(/bank_accounts_provider/);
    await expect(u.sql`insert into bank_accounts (name, purpose, ledger_index, card_clearing_account) values ('x', 'kreditkarte', 1, true)`).rejects.toThrow(
      /bank_accounts_provider/,
    );
    await expect(u.sql`insert into bank_accounts (name, purpose, ledger_index, card_last4) values ('x', 'kreditkarte', 1, '12ab')`).rejects.toThrow(
      /bank_accounts_card_last4/,
    );
  });

  for (const fall of [
    { kontenrahmen: "SKR03", versteuerung: "soll", abrechnung: true, konto: "1730", aufwand: "4920", transit: "1360", bank: "1200" },
    { kontenrahmen: "SKR04", versteuerung: "ist", abrechnung: false, konto: "1461", aufwand: "6805", transit: "1460", bank: "1800" },
  ] as const) {
    it(`${fall.kontenrahmen}: Ausgabe auf ${fall.konto} zählt in der EÜR am Zahltag der Karte, die Sammelabbuchung nicht`, async () => {
      await firma(u, { kontenrahmen: fall.kontenrahmen, versteuerung: fall.versteuerung });
      const k = await karte(u, { cardClearingAccount: fall.abrechnung });
      const ausgabe = await kartenumsatz(u, k.id, -119_00, "2025-12-30");
      await u.bank.allocate(actor, { kind: "kategorie", transactionId: ausgabe, amount: -119_00, kategorie: { kategorie: "telefon", steuersatz: 0 } });
      expect(await gewinn(u, 2025)).toBe(-119_00);
      const vorher = await gewinn(u, 2026);

      // Die Abrechnung wird vom Girokonto abgebucht: auf beiden Seiten Geldtransit
      await u.bank.allocate(actor, { kind: "geldtransit", transactionId: await umsatz(u, -119_00, "2026-01-05"), amount: -119_00 });
      await u.bank.allocate(actor, { kind: "geldtransit", transactionId: await kartenumsatz(u, k.id, 119_00, "2026-01-05"), amount: 119_00 });

      expect(await gewinn(u, 2025)).toBe(-119_00);
      expect(await gewinn(u, 2026)).toBe(vorher);
      expect(await zeilen(u)).toEqual(
        [
          { date: "2025-12-30", account: fall.konto, debit: 0, credit: 119_00 },
          { date: "2025-12-30", account: fall.aufwand, debit: 119_00, credit: 0 },
          { date: "2026-01-05", account: fall.bank, debit: 0, credit: 119_00 },
          { date: "2026-01-05", account: fall.transit, debit: 0, credit: 119_00 },
          { date: "2026-01-05", account: fall.transit, debit: 119_00, credit: 0 },
          { date: "2026-01-05", account: fall.konto, debit: 119_00, credit: 0 },
        ].sort((a, b) => a.date.localeCompare(b.date) || a.account.localeCompare(b.account) || a.debit - b.debit),
      );
    });
  }

  it("auch die Zahlung einer Rechnung und der Geldtransit in einem Schritt buchen auf das Konto der Karte", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const k = await karte(u, { cardClearingAccount: true, iban: IBAN });
    const invoice = await rechnung(u, [{ netto: 100_000, satz: 1900 }]);
    const eingang = await kartenumsatz(u, k.id, 119_000, "2026-10-01");
    await u.bank.allocate(actor, { kind: "invoice", transactionId: eingang, invoiceId: invoice.id, amount: 119_000 });
    expect(await zeilen(u)).toContainEqual({ date: "2026-10-01", account: "1730", debit: 119_000, credit: 0 });

    const ab = await umsatz(u, -50_000);
    // Der Eingang auf der Karte nennt das Geschäftskonto als Gegenkonto
    const an = await kartenumsatz(u, k.id, 50_000, "2026-10-01", "DE89370400440532013000");
    await u.bank.allocateTransfer(actor, { transactionId: ab, counterpartId: an });
    expect(await zeilen(u)).toContainEqual({ date: "2026-10-01", account: "1730", debit: 50_000, credit: 0 });
  });

  it("die Datenbank lehnt die automatische Zuordnung an der Kreditkarte ab, am Zahlungsdienstleister nicht (#3714)", async () => {
    const k = await karte(u);
    await expect(u.sql`update bank_accounts set auto_allocation_enabled = true where id = ${k.id}`).rejects.toThrow(/bank_accounts_auto_allocation/);
  });

  it("Zweck und Sachkonto ändern sich nur vor der ersten Buchung", async () => {
    await firma(u, { kontenrahmen: "SKR04", versteuerung: "soll" });
    const k = await karte(u);
    const aendern = (input: Record<string, unknown>) => u.bank.updateAccount(actor, { id: k.id, name: "Firmenkarte", ...input });
    await aendern({ purpose: "kreditkarte", cardClearingAccount: true, cardLast4: "9876" });
    const stand = async () => (await u.sql`select purpose, ledger_index, card_clearing_account, card_last4 from bank_accounts where id = ${k.id}`)[0];
    expect(await stand()).toEqual({ purpose: "kreditkarte", ledger_index: null, card_clearing_account: true, card_last4: "9876" });
    await aendern({ purpose: "kreditkarte", cardClearingAccount: false });
    expect(await stand()).toEqual({ purpose: "kreditkarte", ledger_index: 1, card_clearing_account: false, card_last4: "9876" });
    await expect(aendern({ purpose: "geschaeft" })).rejects.toThrow(/Ohne IBAN bleibt das Konto eine Kreditkarte/);

    await u.bank.allocate(actor, { kind: "gebuehren", transactionId: await kartenumsatz(u, k.id, -500, "2026-10-01"), amount: -500 });
    await expect(aendern({ purpose: "kreditkarte", cardClearingAccount: true })).rejects.toThrow(/nur, solange kein Umsatz zugeordnet ist/);
    // Name und Kartenziffern bleiben änderbar
    await aendern({ cardLast4: "" });
    expect(await stand()).toEqual({ purpose: "kreditkarte", ledger_index: 1, card_clearing_account: false, card_last4: null });
    await expect(u.sql`update bank_accounts set card_clearing_account = true, ledger_index = null where id = ${k.id}`).rejects.toThrow(
      /das Sachkonto ist fest/,
    );
  });

  it("ein Bankkonto wird vor der ersten Buchung zur Karte und zurück; nach einer Buchung nicht mehr", async () => {
    await u.bank.updateAccount(actor, { id: u.kontoId, name: "Karte", purpose: "kreditkarte", autoAllocationEnabled: false });
    const stand = async () =>
      (await u.sql`select purpose, ledger_index, bank_ledger_index, card_clearing_account from bank_accounts where id = ${u.kontoId}`)[0];
    expect(await stand()).toEqual({ purpose: "kreditkarte", ledger_index: 1, bank_ledger_index: null, card_clearing_account: false });
    await expect(u.bank.updateAccount(actor, { id: u.kontoId, name: "Karte", autoAllocationEnabled: true })).rejects.toThrow(
      /nicht an Privatkonto oder Kreditkarte/,
    );
    await u.bank.updateAccount(actor, { id: u.kontoId, name: "Girokonto", purpose: "geschaeft" });
    expect(await stand()).toEqual({ purpose: "geschaeft", ledger_index: null, bank_ledger_index: null, card_clearing_account: false });

    await u.bank.allocate(actor, { kind: "gebuehren", transactionId: await umsatz(u, -500), amount: -500 });
    await expect(u.bank.updateAccount(actor, { id: u.kontoId, name: "Girokonto", purpose: "kreditkarte" })).rejects.toThrow(
      /solange kein Umsatz zugeordnet ist/,
    );
  });

  it("eine Karte ohne IBAN nimmt Umsätze per Datei ohne IBAN und von Hand an", async () => {
    const k = await karte(u);
    const n26 = readFileSync(new URL("../../../../../../packages/import/test-fixtures/n26.csv", import.meta.url));
    expect((await u.bank.importStatement(actor, { bytes: n26, filename: "n26.csv" }, k.id)).added).toBeGreaterThan(0);
    const von = await import("./von-hand.ts");
    await von.umsatzEintragen(actor, {
      id: crypto.randomUUID(),
      bankAccountId: k.id,
      bookingDate: "2026-09-11",
      amount: -500,
      counterpartyName: "Telefonladen",
    });
    expect(await u.sql`select 1 from bank_transactions where bank_account_id = ${k.id} and amount = -500 and counterparty_name = 'Telefonladen'`).toHaveLength(
      1,
    );
  });

  it("in der Liquiditätsvorschau zählt der Saldo der Karte mit, macht allein aber keinen Kontostand bekannt", async () => {
    const k = await karte(u);
    await u.sql`insert into bank_opening_balances (bank_account_id, cutoff, amount, kind, source, decided_by)
      values (${k.id}, '2025-12-31', -30000, 'set', 'sevdesk', 'test')`;
    const { kontostaende, bankdatenBeginn } = await import("../liquiditaet/konten.ts");
    expect(await kontostaende("2026-10-02")).toMatchObject({ bestand: -30_000, bekannt: false });
    await kartenumsatz(u, k.id, -500, "2026-09-01");
    expect(await bankdatenBeginn()).toBeNull();
  });

  it("eine ausgeschlossene Karte sperrt die Kreditkartenabrechnung nicht", async () => {
    const manual = await import("../buchhaltung/manual.ts");
    const k = await karte(u, { cardClearingAccount: true });
    expect(await manual.karteAufAbrechnung()).toBe(true);
    await u.sql`update bank_accounts set excluded_at = now() where id = ${k.id}`;
    expect(await manual.karteAufAbrechnung()).toBe(false);
  });

  it("SKR04: ein Umsatz der Karte auf der Kreditkartenabrechnung bucht auf 3610", async () => {
    await firma(u, { kontenrahmen: "SKR04", versteuerung: "soll" });
    const k = await karte(u, { cardClearingAccount: true });
    await u.bank.allocate(actor, { kind: "gebuehren", transactionId: await kartenumsatz(u, k.id, -500, "2026-10-01"), amount: -500 });
    expect(await zeilen(u)).toContainEqual({ date: "2026-10-01", account: "3610", debit: 0, credit: 500 });
  });

  it("eine Karte mit IBAN ist auch nicht Gläubigerkonto einer Lastschrift", async () => {
    const k = await karte(u, { iban: IBAN });
    await expect(u.bank.createDirectDebitFile(actor, { bankAccountId: k.id, items: [] } as never)).rejects.toThrow(/Gläubigerkonto/);
  });

  it("die Karte zählt bei den offenen Posten, ist aber weder Auftraggeber- noch Gläubigerkonto", async () => {
    const k = await karte(u, { iban: IBAN });
    const offen = await import("../vollstaendigkeit/index.ts");
    expect((await offen.kontoAbdeckung()).map((z) => z.name)).toContain("Firmenkarte");
    await expect(u.bank.createSepaTransfer(actor, { bankAccountId: k.id, executionDate: "2099-01-01", items: [] } as never)).rejects.toThrow(
      /Bankkonto mit IBAN als Auftraggeberkonto/,
    );
  });

  it("die Kreditkartenabrechnung führt „Bank“, solange eine Karte darauf bucht", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll", rechtsform: "gmbh" });
    const buchen = async () => {
      const manual = await import("../buchhaltung/index.ts");
      return manual.createManualEntry(
        actor,
        {
          date: "2026-10-01",
          description: "Kartenumsatz",
          kind: "umbuchung",
          lines: [
            { account: "4930", debit: 10_00, credit: 0 },
            { account: "1730", debit: 0, credit: 10_00 },
          ],
        },
        "2026-12-01",
      );
    };
    await buchen();
    await karte(u, { cardClearingAccount: true });
    await expect(buchen()).rejects.toThrow("Konto 1730 führt das Nebenbuch Bank (Kreditkarte)");
  });
});
