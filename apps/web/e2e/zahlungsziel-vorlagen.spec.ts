import { expect, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { gehe } from "./warten.ts";

test.use({ storageState: SESSION });

for (const [pfad, label, speichern] of [
  ["/rechnungen/wiederkehrend/neu", "Zahlungsziel in Tagen", "Vorlage anlegen"],
  ["/dauerbelege/neu", "Fällig Tage nach dem Termin", "Dauerbeleg anlegen"],
] as const) {
  test(`${speichern}: leeres Zahlungsziel meldet einen Feldfehler`, async ({ page }) => {
    await gehe(page, pfad);
    const feld = page.getByLabel(label, { exact: true });
    await feld.fill("");
    await page.getByRole("button", { name: speichern, exact: true }).click();
    await expect(feld).toHaveAttribute("aria-invalid", "true");
    await expect(feld).toHaveAccessibleDescription(/ganzen? Tagen? von 0 bis 120/i);
    await feld.fill("0");
    await expect(feld).not.toHaveAttribute("aria-invalid", "true");
  });
}
