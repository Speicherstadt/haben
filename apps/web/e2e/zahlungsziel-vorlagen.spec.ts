import { expect, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { editorAbschnittKopf, editorAbschnittOeffnen } from "./editor-abschnitte.ts";
import { gehe } from "./warten.ts";

test.use({ storageState: SESSION });

for (const [pfad, label, speichern] of [
  ["/rechnungen/wiederkehrend/neu", "Zahlungsziel in Tagen", "Vorlage anlegen"],
  ["/dauerbelege/neu", "Fällig Tage nach dem Termin", "Dauerbeleg anlegen"],
] as const) {
  test(`${speichern}: leeres Zahlungsziel meldet einen Feldfehler`, async ({ page }) => {
    await gehe(page, pfad);
    const serie = pfad.startsWith("/rechnungen/wiederkehrend");
    // In der Serie steht das Zahlungsziel eingeklappt unter „Zahlung“ (#355)
    if (serie) await editorAbschnittOeffnen(page, "Zahlung");
    const feld = page.getByLabel(label, { exact: true });
    await feld.fill("");
    // Wieder zugeklappt: Speichern klappt den Abschnitt mit dem Fehler auf, der Fokus steht im Feld
    if (serie) await editorAbschnittKopf(page, "Zahlung").click();
    await page.getByRole("button", { name: speichern, exact: true }).click();
    await expect(feld).toHaveAttribute("aria-invalid", "true");
    await expect(feld).toBeFocused();
    await expect(feld).toHaveAccessibleDescription(/(ganzen? Tagen?|ganze Zahl) von 0 bis 120/i);
    await feld.fill("0");
    await expect(feld).not.toHaveAttribute("aria-invalid", "true");
  });
}
