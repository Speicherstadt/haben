import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";
import { STANDARD_SORTIERUNG } from "./umsatzliste.ts";

/*
 * Gleich hohe Belege und Kartenzahlungen (#3739), das Beispiel aus dem Issue: Liste, Detailansicht und Sammelbestätigung
 * zeigen und buchen denselben Beleg, auch wenn nur ein Umsatz geladen oder markiert ist. Daten erfunden.
 */
describe.skipIf(!testDatabaseUrl)("Gleich hohe Belege in der Bankliste (Postgres, #3739)", () => {
  let bank: typeof import("./index.ts");
  let bestaetigen: typeof import("./bestaetigen.ts");
  let liste: typeof import("./umsatzauswahl.ts");
  let documents: typeof import("../belege/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    bestaetigen = await import("./bestaetigen.ts");
    liste = await import("./umsatzauswahl.ts");
    documents = await import("../belege/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate document_settlements, document_cancellations, write_offs, allocations, bank_transactions, bank_imports,
      bank_accounts, journal_lines, journal_entries, document_amounts, documents, vat_returns, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY',
              'DE89370400440532013000', 'ist', 'SKR03')`;
  });

  /** Gebuchter Beleg über 13,50 €, bezahlt über das Geschäftskonto */
  async function beleg(invoiceNumber: string, documentDate: string) {
    const bytes = new TextEncoder().encode(`\u00ff${invoiceNumber}`);
    bytes.set([0xff, 0xd8, 0xff]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `${invoiceNumber}.jpg` });
    const amounts = [{ taxRate: 700, net: 1262, tax: 88 }];
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Flughafenbus Musterstadt GmbH",
        supplierUstId: "",
        invoiceNumber,
        documentDate,
        dueDate: null,
        category: "fahrtkosten",
        payment: "bank",
        note: "",
        amounts,
      }),
    );
    await documents.bookDocument(actor, id);
    return id;
  }

  /** Kartenzahlungen ohne IBAN und ohne Belegnummer; der Zweck benennt den Umsatz im Test */
  async function kartenzahlungen(...rows: [datum: string, zweck: string, an?: string][]) {
    const header = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n`;
    const columns = `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
    const lines = rows.map(([datum, zweck, an = "Kartenzahlung Flughafenbus Musterstadt"]) =>
      [datum, datum, "Gebucht", "Testfirma", an, zweck, "Ausgang", "", "-13,50", "", "", ""].map((c) => `"${c}"`).join(";"),
    );
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(`${header + columns + lines.join("\n")}\n`), filename: "a.csv" }, null);
  }

  const idVon = async (zweck: string) => (await sql<{ id: string }[]>`select id from bank_transactions where purpose = ${zweck}`)[0]!.id;
  const zugeordnet = async () =>
    Object.fromEntries(
      (
        await sql<{ purpose: string; invoice_number: string }[]>`
          select t.purpose, d.invoice_number from allocations a join bank_transactions t on t.id = a.transaction_id join documents d on d.id = a.document_id`
      ).map((r) => [r.purpose, r.invoice_number]),
    );
  const gezeigt = async (suche = "") =>
    Object.fromEntries(
      (await liste.umsatzauswahl(await bank.listAccounts(), "offen", suche, STANDARD_SORTIERUNG)).map((r) => [r.purpose, r.suggestion?.number ?? null]),
    );
  const imDetail = async (zweck: string) => (await bank.transactionDetail(await idVon(zweck)))?.suggestions[0]?.item.number ?? null;

  async function beispiel() {
    await beleg("F-1001", "2026-12-01");
    await beleg("F-1002", "2026-12-03");
    await kartenzahlungen(["02.12.26", "Fahrt eins"], ["04.12.26", "Fahrt zwei"]);
  }

  it("zeigt je Umsatz den Beleg mit dem näheren Datum, in Liste und Detailansicht", async () => {
    await beispiel();
    expect(await gezeigt()).toEqual({ "Fahrt eins": "F-1001", "Fahrt zwei": "F-1002" });
    expect([await imDetail("Fahrt eins"), await imDetail("Fahrt zwei")]).toEqual(["F-1001", "F-1002"]);
  });

  it("bucht beide Vorschläge in einem Schritt", async () => {
    await beispiel();
    expect(await bestaetigen.bestaetigeVorschlaege(actor, [await idVon("Fahrt zwei"), await idVon("Fahrt eins")])).toBe(2);
    expect(await zugeordnet()).toEqual({ "Fahrt eins": "F-1001", "Fahrt zwei": "F-1002" });
  });

  it("gibt es nur einen Beleg, bekommt ihn nur ein Umsatz, auch wenn die Suche den anderen ausblendet", async () => {
    await beleg("F-1001", "2026-12-01");
    await kartenzahlungen(["02.12.26", "Fahrt eins"], ["04.12.26", "Fahrt zwei"]);
    expect(await gezeigt()).toEqual({ "Fahrt eins": "F-1001", "Fahrt zwei": null });
    expect(await gezeigt("Fahrt zwei")).toEqual({ "Fahrt zwei": null });
    expect(await imDetail("Fahrt zwei")).toBeNull();
    // Der Beleg bleibt von Hand wählbar
    const detail = await bank.transactionDetail(await idVon("Fahrt zwei"));
    expect(detail?.candidates.map((c) => c.number)).toEqual(["F-1001"]);
  });

  it("bestätigt für eine einzelne Zeile den Beleg, den die Liste zeigt", async () => {
    await beleg("F-1001", "2026-12-01");
    await beleg("F-0990", "2026-11-28");
    await kartenzahlungen(["01.12.26", "Fahrt eins"], ["02.12.26", "Fahrt zwei"]);
    // In der Reihenfolge der Belege; für sich allein bekäme „Fahrt eins“ den Beleg vom selben Tag
    expect(await gezeigt()).toEqual({ "Fahrt eins": "F-0990", "Fahrt zwei": "F-1001" });
    await bestaetigen.bestaetigeVorschlaege(actor, [await idVon("Fahrt eins")]);
    expect(await zugeordnet()).toEqual({ "Fahrt eins": "F-0990" });
  });

  it("eine Voranmeldung über denselben Betrag ändert den Beleg der Detailansicht nicht", async () => {
    await beleg("F-1001", "2026-12-01");
    await sql`insert into vat_returns (year, month, kz83, status, sent_at) values (2026, 10, 1350, 'sent', now())`;
    await kartenzahlungen(["02.12.26", "Umsatzsteuer 10/2026", "Finanzamt Regensburg"], ["04.12.26", "Fahrt zwei"]);
    // Die Liste kennt die Voranmeldung nicht; die Detailansicht zeigt sie zuerst und verteilt die Belege wie die Liste
    expect(await gezeigt()).toEqual({ "Umsatzsteuer 10/2026": "F-1001", "Fahrt zwei": null });
    expect(await imDetail("Fahrt zwei")).toBeNull();
    const detail = await bank.transactionDetail(await idVon("Umsatzsteuer 10/2026"));
    expect(detail?.suggestions.map((s) => s.item.type)).toEqual(["ustva", "document"]);
  });

  it("ein anders gebuchter Umsatz belegt keinen Beleg mehr, der nächste rückt nach", async () => {
    await beleg("F-1001", "2026-12-01");
    await kartenzahlungen(["02.12.26", "Fahrt eins"], ["04.12.26", "Fahrt zwei"]);
    await bank.allocate(actor, { kind: "privat", transactionId: await idVon("Fahrt eins"), amount: -1350 });
    expect(await gezeigt()).toEqual({ "Fahrt zwei": "F-1001" });
  });
});
