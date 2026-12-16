import { describe, expect, it } from "vitest";
import { datevYearSums } from "./index.ts";

// TDD-Review #2786, Runde 2, Gegenprobe zu cf08ee467: die Konten von § 13b in VERRECHNUNG der Jahressummen (ust13b). Sie
// wirken nur, wenn die Kanzlei die Umsatzsteuer nach § 13b direkt mit der Vorsteuer nach § 13b verrechnet; über 1789/3840
// haben beide Seiten keine Art und zählen ohnehin nicht. Eine solche Verrechnung ist eine Umbuchung zwischen Steuerkonten
// und zählt nicht. DATEV-Kontenrahmen 2026: SKR03 1785/1578 ohne Satz und 1787/1577 zu 19 %, SKR04 3835/1408 und
// 3837/1407; Fremdleistungen 19 % SKR03 3106, SKR04 5906. Beträge erfunden.
const b = (amount: number, side: "S" | "H", account: string, contraAccount: string) => ({ amount, side, account, contraAccount, buKey: "" });

describe("Review Runde 2: Jahressummen mit direkter Verrechnung von § 13b", () => {
  it.each([
    ["SKR03", "3106", "1200", "1785", "1578"],
    ["SKR03", "3106", "1200", "1787", "1577"],
    ["SKR04", "5906", "1800", "3835", "1408"],
    ["SKR04", "5906", "1800", "3837", "1407"],
  ] as const)("%s: %s/%s, Verrechnung %s an %s ändert die Summen nicht", (kr, fremdleistung19, bank, ust, vorsteuer) => {
    // Fremdleistung 119 € brutto über die Bank: netto 100 €, Vorsteuer 19 €; die Verrechnung von 7 € ändert daran nichts
    const jahr = [b(11_900, "S", fremdleistung19, bank)];
    const erwartet = { einnahmen: { net: 0, tax: 0 }, ausgaben: { net: 10_000, tax: 1_900 } };
    expect(datevYearSums(jahr, kr)).toEqual(erwartet);
    expect(datevYearSums([...jahr, b(700, "S", ust, vorsteuer)], kr)).toEqual(erwartet);
  });
});
