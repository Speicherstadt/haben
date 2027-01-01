import { unzipSync } from "fflate";
import { expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Umsätze von Hand im Jahresarchiv (#1867): Jeder Eintrag hat einen Import „hand“ in bank/importe.csv und eine Zeile in
 * bank/von-hand.csv mit der letzten Fundstelle und dem Bezug des Stornos; frühere Fundstellen stehen im Audit-Log.
 */

it.skipIf(!testDatabaseUrl)(
  "Jahresarchiv nennt Umsätze von Hand mit letzter Fundstelle und Storno",
  async () => {
    const sql = await setupTestDb();
    try {
      const { exportYear } = await import("./export.ts");
      const bank = await import("../bank/index.ts");
      const [calendar] = await sql<{ year: number }[]>`select extract(year from now() at time zone 'Europe/Berlin')::int as year`;
      const year = calendar!.year;
      const actor = "test-von-hand-archiv";
      const konto = await bank.createAccount(actor, { name: "Geschäftskonto", iban: "DE45 1203 0000 1234 5678 90" });
      const eintrag = (amount: number, counterpartyName: string) => ({
        id: crypto.randomUUID(),
        bankAccountId: konto.id,
        // Ein Umsatz von Hand liegt nie in der Zukunft; der 1. Januar ist an jedem Tag des Jahres vorbei
        bookingDate: `${year}-01-01`,
        amount,
        counterpartyName,
        reference: "Auszug 1, Position 2",
      });
      const bleibt = await bank.umsatzEintragen(actor, eintrag(-49_90, "Büromarkt Nord"));
      await bank.fundstelleSetzen(actor, { transactionId: bleibt.transactionId, reference: "Auszug 1, Position 3" });
      const falsch = await bank.umsatzEintragen(actor, eintrag(12_00, "Kundin Meyer"));
      const storno = await bank.umsatzStornieren(actor, falsch.transactionId);

      const chunks: Uint8Array[] = [];
      for await (const chunk of exportYear(year)) chunks.push(chunk);
      const files = unzipSync(Buffer.concat(chunks));
      const datei = (path: string) => new TextDecoder().decode(files[path]);

      const [header, ...rows] = datei("bank/von-hand.csv").replace(/^﻿/, "").trimEnd().split("\r\n");
      expect(header).toBe("Konto;Buchungsdatum;Betrag;Gegenpartei;Fundstelle;Fundstelle eingetragen;Storno von;Eingetragen von;Eingetragen;Umsatz-ID");
      expect(rows).toHaveLength(3);
      const zeile = (id: string) => rows.find((r) => r.endsWith(`;${id}`))!;
      expect(zeile(bleibt.transactionId)).toMatch(new RegExp(`^DE45120300001234567890;${year}-01-01;-49,90;Büromarkt Nord;Auszug 1, Position 3;.+;;${actor};`));
      expect(zeile(falsch.transactionId)).toContain(";12,00;Kundin Meyer;Auszug 1, Position 2;");
      // Die Gegenzeile hat keine Fundstelle und verweist auf den stornierten Umsatz
      expect(zeile(storno.transactionId)).toContain(`;-12,00;Kundin Meyer;;;${falsch.transactionId};${actor};`);

      expect(datei("bank/importe.csv").match(/;Von Hand;[0-9a-f]{64};hand;/g)).toHaveLength(3);
      expect(datei("protokoll/audit.csv")).toContain(`;${actor};bank_manual_entry_references;`);
      expect(datei("index.xml")).toContain("von-hand.csv");
      expect(datei("LIESMICH.txt")).toContain("bank/von-hand.csv");
    } finally {
      await sql.end();
    }
  },
  60_000,
);
