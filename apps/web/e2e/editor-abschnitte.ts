import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Klappt einen eingeklappten Abschnitt des Rechnungs- und Angebotseditors auf, wenn er zu ist („Weitere Angaben“,
 * „Zahlungsplan“, „Anhänge“, „Gesamtrabatt“, #2457), und gibt den Bereich zurück
 */
export async function editorAbschnittOeffnen(page: Page, name: string): Promise<Locator> {
  const bereich = page.getByRole("region", { name, exact: true });
  const details = bereich.locator(":scope > details");
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await details.locator(":scope > summary").click();
    await expect(details).toHaveJSProperty("open", true);
  }
  return bereich;
}
