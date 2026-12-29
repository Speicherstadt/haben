import { describe, expect, it } from "vitest";
import { type BankCsvMapping, bankMappingProblem, parseMappedStatement, readBankCsv } from "./index.ts";

function csv(text: string) {
  const file = readBankCsv(new TextEncoder().encode(text));
  if ("error" in file) throw new Error(file.error);
  return file;
}

const zuordnung = (header: string[], columns: BankCsvMapping["columns"]): BankCsvMapping => ({ header, columns, amountFormat: "de" });

describe("Zitate in den Meldungen der Spaltenzuordnung", () => {
  it("kürzt die Zelle unter Haben", () => {
    const lang = `-${"0".repeat(200)}5,00`;
    const file = csv(`Datum;Soll;Haben\n01.10.2026;5,00;\n02.10.2026;;${lang}\n`);
    const { rows } = parseMappedStatement(file.records, 0, zuordnung(["Datum", "Soll", "Haben"], { bookingDate: 0, debit: 1, credit: 2 }));
    expect(rows[1]!.errors).toEqual([expect.stringMatching(new RegExp(`^Unter „Haben“ steht „${lang.slice(0, 100)}…“ mit Minus;`))]);
  });

  it("kürzt den Spaltennamen", () => {
    const header = ["Datum", "Betrag", "n".repeat(500)];
    const gekuerzt = `„${"n".repeat(100)}…“`;
    const basis = zuordnung(header, { bookingDate: 0, amount: 1 });
    expect(bankMappingProblem({ ...basis, extraPurposeColumns: [2, 2] })).toBe(`Die Spalte ${gekuerzt} ist zweimal als Verwendungszweck zugeordnet`);
    expect(bankMappingProblem({ ...basis, columns: { ...basis.columns, purpose: 2 }, extraPurposeColumns: [2] })).toBe(
      `Die Spalte ${gekuerzt} ist Verwendungszweck und Verwendungszweck zugeordnet`,
    );
  });
});
