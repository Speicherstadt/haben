import { expect, type Locator } from "@playwright/test";

/**
 * Steuersatz am Eingangsbeleg wählen (TaxRateField, #696): Das Feld ist eine Combobox mit Freitext statt eines
 * `<select>`. Die Zahl tippen („19“, „7“, „0“ oder „7,8“) und mit Enter die passende Zeile übernehmen.
 */
export async function pickTaxRate(field: Locator, rate: string): Promise<void> {
  await field.click();
  await field.fill(rate);
  await field.press("Enter");
  await expect(field).toHaveValue(`${rate} %`);
}
