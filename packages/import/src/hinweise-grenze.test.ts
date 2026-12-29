import { describe, expect, it } from "vitest";
import { enableBankingStatement } from "./enablebanking/map.ts";
import { fintsStatement } from "./fints/map.ts";
import { parseStatement } from "./parse.ts";
import { parseGooglePlayEarnings } from "./stores/reports.ts";
import { vividAbruf } from "./vivid/batch.ts";

/* Hinweise bleiben am Import gespeichert: Jedes Format nennt höchstens 100 einzeln und kürzt Zitate aus der Quelle */
const LANG = "X".repeat(5_000);
const GEKUERZT = `${"X".repeat(100)}…`;
const VIELE = 250;

const camt = (eintraege: string) =>
  new TextEncoder().encode(
    `<Document><BkToCstmrStmt><Stmt><Acct><Id><IBAN>DE89370400440532013000</IBAN></Id><Ccy>EUR</Ccy></Acct>${eintraege}</Stmt></BkToCstmrStmt></Document>`,
  );
const eintrag = (status: string) =>
  `<Ntry><Amt Ccy="EUR">1.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts>${status}</Sts><BookgDt><Dt>2026-01-07</Dt></BookgDt></Ntry>`;

describe("Hinweise je Umsatz", () => {
  it("CAMT: 100 einzeln, dann die Zahl der weiteren; vorgemerkte Umsätze bleiben gezählt", () => {
    const auszug = parseStatement(camt(`${eintrag(LANG).repeat(VIELE)}${eintrag("PDNG")}${eintrag("BOOK")}`));
    expect(auszug.warnings).toHaveLength(102);
    expect(auszug.warnings[0]).toBe(`Umsatz mit Status ${GEKUERZT} übersprungen (Auszug 1, Umsatz 1).`);
    expect(auszug.warnings.at(-2)).toBe("150 weitere Hinweise zu dieser Datei.");
    expect(auszug.warnings.at(-1)).toBe("1 vorgemerkter Umsatz wurde übersprungen.");
  });

  it("Enable Banking", () => {
    const transactions = Array.from({ length: VIELE }, () => ({ status: "RJCT", entry_reference: LANG }));
    const auszug = enableBankingStatement({ account: {}, transactions, balances: [], dateFrom: "2026-01-01", dateTo: "2026-01-31" } as never);
    expect(auszug.warnings).toHaveLength(101);
    expect(auszug.warnings[0]).toBe(`Umsatz ${GEKUERZT} mit Status RJCT übersprungen.`);
    expect(auszug.warnings.at(-1)).toBe("150 weitere Hinweise zu dieser Datei.");
  });

  it("FinTS", () => {
    const transactions = Array.from({ length: VIELE }, () => ({ statusUnbekannt: true, bankReference: LANG }));
    const auszug = fintsStatement({ iban: "DE89370400440532013000", statements: [{ transactions }], dateFrom: "2026-01-01", dateTo: "2026-01-31" } as never);
    expect(auszug.warnings).toHaveLength(101);
    expect(auszug.warnings[0]).toBe(`Umsatz ${GEKUERZT} mit unbekanntem Status übersprungen.`);
    expect(auszug.warnings.at(-1)).toBe("150 weitere Hinweise zu dieser Datei.");
  });

  it("Google Play: unbekannte Zeilenarten", () => {
    const zeilen = Array.from({ length: VIELE }, (_, i) => `"Jan 5, 2026",${LANG}${i},1.00,EUR`);
    const csv = `Transaction Date,Transaction Type,Amount (Merchant Currency),Merchant Currency\n${zeilen.join("\n")}\n`;
    const { statement } = parseGooglePlayEarnings(new TextEncoder().encode(csv));
    expect(statement.warnings).toHaveLength(101);
    expect(statement.warnings[0]).toBe(`Unbekannte Zeilenart „${GEKUERZT}“ (1×): mit ihrem Betrag im Nettobetrag enthalten.`);
  });

  it("Vivid: verspätet gebuchte Umsätze", () => {
    const transactions = Array.from({ length: VIELE }, (_, i) => ({
      id: `${i}-${LANG}`,
      type: "card_payment",
      state: "completed",
      amount: "-1.00",
      currency: "EUR",
      show_at: "2025-12-20T09:00:00Z",
      updated_at: "2026-01-02T09:00:00Z",
    }));
    const { statement } = vividAbruf({
      account: { id: "konto", currency: "EUR", account_details: [] },
      transactions,
      dateFrom: "2026-01-01",
      dateTo: "2026-01-31",
      fetchedAt: "2026-01-31T06:00:00+01:00",
      fetchId: "abruf-1",
    } as never);
    expect(statement.warnings).toHaveLength(101);
    expect(statement.warnings[0]).toMatch(/^0-X+…: Tag 2025-12-20 vor dem Abrufbeginn/);
    expect(statement.warnings[0]!.length).toBeLessThan(200);
  });
});
