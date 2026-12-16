import { expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/** Zwei gleiche Kartenzahlungen am selben Tag, wie sie ein Export enthalten kann */
const consorsbank = new TextEncoder().encode(
  [
    "Allgemeine Informationen",
    "Konto;Inhaber;Exportdatum",
    "123456789;Erika Mustermann;02.10.2026, 09:00:00",
    "",
    "Kontostand",
    "Saldo;Währung für Saldo;Datum;max. Verfügungsrahmen;Währung für max. Verfügungsrahmen",
    "1.000,00;EUR;02.10.2026;2.000,00;EUR",
    "Kontoumsätze",
    "Buchung ;Valuta;Sender / Empfänger;IBAN;BIC;Buchungstext;Verwendungszweck;Kategorie;Stichwörter;Umsatz geteilt;Betrag;Währung",
    "01.10.2026;01.10.2026;Musterladen;n/a;n/a;VISA Kartenzahlung;Einkauf 4711;n/a;n/a;n/a;-10,00;EUR",
    "01.10.2026;01.10.2026;Musterladen;n/a;n/a;VISA Kartenzahlung;Einkauf 4711;n/a;n/a;n/a;-10,00;EUR",
  ].join("\n"),
);

it.skipIf(!testDatabaseUrl)(
  "lässt zwei Zeilen derselben Consorsbank-Datei von Hand als Dublette markieren (#2514)",
  async () => {
    const sql = await setupTestDb();
    try {
      const bank = await import("./index.ts");
      const { manuelleDublettenOriginale, markiereManuelleDublette } = await import("./duplicate-review.ts");
      const actor = "test-user";
      const konto = await bank.createAccount(actor, { name: "Consorsbank", iban: "DE60123456780012345678" });
      await expect(bank.importStatement(actor, { bytes: consorsbank, filename: "Umsatzuebersicht_123456789.csv" }, konto.id)).resolves.toMatchObject({
        added: 2,
      });
      const [erste, zweite] = await sql<{ id: string }[]>`select id from bank_transactions where bank_account_id = ${konto.id} order by dedup_hash`;
      expect(erste!.id).not.toBe(zweite!.id);

      expect(await manuelleDublettenOriginale({ transactionId: erste!.id, suche: "" })).toEqual([expect.objectContaining({ id: zweite!.id, amount: -1_000 })]);
      await markiereManuelleDublette(actor, { transactionId: erste!.id, originalId: zweite!.id, requestId: crypto.randomUUID() });
      expect((await bank.listAccounts()).find(({ id }) => id === konto.id)).toMatchObject({ openCount: 1 });
    } finally {
      await sql.end();
    }
  },
  30_000,
);
