import { TAX_TREATMENTS } from "@haben/core";
import { expect, type Page, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { kundeWaehlen, weitereAngabenOeffnen } from "./einrichtung.ts";
import { editorAbschnittOeffnen } from "./editor-abschnitte.ts";
import { gehe } from "./warten.ts";
import { pickOption } from "./pick-option.ts";

/*
 * Umsatzsteuer als Vorgabe am Kontakt (#2512, docs/rechnungen-umsatzsteuer.md#umsatzsteuer-vom-kunden): am Kontakt
 * „Bauleistung“ wählen, der neue Rechnungsentwurf übernimmt sie mit dem Kunden; ein Kunde ohne Vorgabe bringt die aus den
 * Einstellungen zurück. Am Ende steht der Kontakt wieder auf „wie in den Einstellungen“, damit die übrigen Tests von
 * „mit-daten“ den Stand nach „ablauf“ sehen. Was REST, Vorlagen und Abrechnen übernehmen, prüfen die Unit-Tests.
 */

test.use({ storageState: SESSION });
test.describe.configure({ mode: "serial" });

const BAU = TAX_TREATMENTS.bauleistung_13b.label;
const REGULAER = TAX_TREATMENTS.regulaer.label;
const VORGABE = "wie in den Einstellungen";

async function vorgabeSetzen(page: Page, wert: string) {
  await gehe(page, "/kontakte");
  await page
    .getByRole("link", { name: /Nordwerk Software GmbH/ })
    .first()
    .click();
  await expect(page.getByRole("form", { name: "Kontakt" })).toBeVisible();
  await weitereAngabenOeffnen(page);
  const feld = page.getByRole("form", { name: "Kontakt" }).getByRole("combobox", { name: "Umsatzsteuer", exact: true });
  if ((await feld.textContent())?.includes(wert)) return;
  await pickOption(feld, wert);
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText(/Gespeichert/)).toBeVisible();
}

test("Umsatzsteuer am Kontakt vorgeben, der neue Entwurf übernimmt sie mit dem Kunden", async ({ page }) => {
  await vorgabeSetzen(page, BAU);

  await gehe(page, "/rechnungen/neu");
  await editorAbschnittOeffnen(page, "Steuer und Währung");
  const umsatzsteuer = page.getByRole("combobox", { name: "Umsatzsteuer", exact: true });
  await expect(umsatzsteuer).toContainText(REGULAER);
  await kundeWaehlen(page, "Nordwerk Software GmbH · Hamburg");
  await expect(umsatzsteuer).toContainText(BAU);
  await kundeWaehlen(page, "Rheinpixel GmbH · Köln");
  await expect(umsatzsteuer).toContainText(REGULAER);

  // Selbst gewählt bleibt sie beim Kundenwechsel
  await pickOption(umsatzsteuer, BAU);
  await kundeWaehlen(page, "Alpenblick Media AG · München");
  await expect(umsatzsteuer).toContainText(BAU);

  await vorgabeSetzen(page, VORGABE);
});

test.afterAll(async ({ browser }) => {
  // Falls der Test vor dem Zurücksetzen abbrach
  const page = await browser.newPage({ storageState: SESSION });
  await vorgabeSetzen(page, VORGABE);
  await page.close();
});
