import { ACCOUNTS, type Kontenrahmen } from "./kontenplan.ts";

/**
 * Die Vorsteuerkonten, die #696 neu bebucht (16 %, 5 %, eigener Satz), mit ihrem Schlüssel. Vorher waren sie für
 * Umbuchungen frei: Eine Zeile dort ohne diesen Schlüssel ist Bestand und zählt weiter nicht als Vorsteuer, weder in Kz 66
 * noch in der EÜR (docs/entwicklung.md, „Neue Systemkonten“: Bestand nicht umdeuten).
 */
export function isLegacyLineOnNewInputTaxAccount(kontenrahmen: Kontenrahmen, line: { account: string; taxCode?: string | null }): boolean {
  const konten = ACCOUNTS[kontenrahmen].vorsteuer;
  // Auf „Abziehbare Vorsteuer“ stehen der eigene Satz und ab 2024 auch 16 % und 5 % (input-tax-2020.ts)
  const codes: Record<string, readonly string[]> = { [konten[1600]]: ["VSt16"], [konten[500]]: ["VSt5"], [konten.custom]: ["VStAndere", "VSt16", "VSt5"] };
  const erlaubt = codes[line.account];
  return erlaubt !== undefined && !erlaubt.includes(line.taxCode ?? "");
}
