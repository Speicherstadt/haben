/**
 * Konto der Vorsteuer zu 16 % und 5 % (2. Halbjahr 2020, § 28 UStG) im Buchungsjahr. DATEV hat SKR03 1575/1568 und SKR04
 * 1405/1403 zum Jahreswechsel 2023/2024 gelöscht bzw. reserviert; ab 2024 gehört die Steuer auf „Abziehbare Vorsteuer“
 * (SKR03 1570, SKR04 1400), Bebuchen der alten Konten löst dort #REW00237 bzw. #REW00263 aus (DATEV Dok.-Nr. 1029365,
 * Kap. 4.1). Die Buchung kontiert mit der heutigen Ausgabe (inputTaxAccount); erst das Journal setzt sie für ein
 * Buchungsjahr bis 2023 auf die damaligen Konten. „Abziehbare Vorsteuer“ teilt sich der Satz mit dem eigenen Satz (#696),
 * deshalb nach Schlüssel und nicht über KONTENAENDERUNGEN, die nach der Kontonummer gehen.
 */
export const LETZTES_JAHR_EIGENE_KONTEN_2020 = 2023;

/**
 * Die Konten dazu, eine Quelle für kontenplan.ts: „Abziehbare Vorsteuer 16 %“ und „5 %“ bis 2023, „Abziehbare Vorsteuer“ ab 2024
 * (DATEV Dok.-Nr. 1029365, Kap. 4.1; DATEV-Kontenrahmen 2026).
 * Ohne Import, weil kontenaenderungen.ts diese Datei beim Laden braucht und kontenplan.ts über die Kontennamen daran hängt.
 */
export const INPUT_TAX_2020_ACCOUNTS = {
  SKR03: { 1600: "1575", 500: "1568", custom: "1570" },
  SKR04: { 1600: "1405", 500: "1403", custom: "1400" },
} as const;

export function inputTax2020AccountInYear(kontenrahmen: "SKR03" | "SKR04", line: { account: string; taxCode?: string | null }, jahr: number): string {
  const konten = INPUT_TAX_2020_ACCOUNTS[kontenrahmen];
  const damals = line.taxCode === "VSt16" ? konten[1600] : line.taxCode === "VSt5" ? konten[500] : null;
  if (damals === null || (line.account !== damals && line.account !== konten.custom)) return line.account;
  return jahr <= LETZTES_JAHR_EIGENE_KONTEN_2020 ? damals : konten.custom;
}
