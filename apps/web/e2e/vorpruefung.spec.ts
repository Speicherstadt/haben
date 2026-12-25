import { periodKey, periodLabel, previousPeriod } from "@haben/core";
import { expect, test } from "@playwright/test";
import { SESSION, YEAR } from "./daten.ts";
import { gehe } from "./warten.ts";

/*
 * Auswertungen › Vorprüfung (#4061) mit dem Grundbestand: von den Auswertungen aus erreichbar, je Monat, und jeder Hinweis
 * führt zu seinen Einträgen. Was gemeldet wird, prüft vorpruefung.test.ts mit eigenen Daten.
 */

test.use({ storageState: SESSION });

test("Vorprüfung: aus den Auswertungen öffnen, Monat wechseln, einem Hinweis folgen", async ({ page }) => {
  await gehe(page, "/auswertungen");
  await page.getByRole("link", { name: /Vorprüfung/ }).click();
  await expect(page).toHaveURL(/\/auswertungen\/vorpruefung/);

  const januar = { year: YEAR, month: 1 };
  const dezember = previousPeriod(januar);
  await gehe(page, `/auswertungen/vorpruefung?monat=${periodKey(januar)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(periodLabel(januar));
  await page.getByRole("link", { name: `Vormonat ${periodLabel(dezember)}` }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(periodLabel(dezember));
  await page.getByLabel("Monat", { exact: true }).selectOption(periodKey(januar));
  await expect(page).toHaveURL(new RegExp(`monat=${periodKey(januar)}`));

  // Der Grundbestand gibt keine Voranmeldung für Januar ab
  await page.getByRole("link", { name: /Voranmeldung Januar .* noch nicht abgegeben/ }).click();
  await expect(page).toHaveURL(new RegExp(`/umsatzsteuer/${periodKey(januar)}$`));
});
