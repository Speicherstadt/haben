import { expect, type Locator, type Page, test } from "@playwright/test";
import { SESSION, YEAR } from "./daten.ts";
import { axeVerstoesse } from "./einrichtung.ts";
import { HANDY } from "./kopfzeile.ts";
import { gehe, mitServerAufrufen } from "./warten.ts";

/*
 * Auswertungen › Planung (#1611): aus dem Vorschlag einen Plan für das nächste Jahr anlegen, ansehen, am Handy lesen und wieder
 * löschen. Andere Dateien buchen und legen nebenher Vorlagen an, deshalb stehen hier nur Beträge des Dauerbelegs Miete; gerechnet
 * wird in packages/core/src/bwa-plan*.test.ts und auswertungen/plan-*.test.ts.
 */

test.use({ storageState: SESSION });
test.describe.configure({ mode: "serial" });

const JAHR = YEAR + 1;
const plan = (page: Page, titel: "Plan" | "Vorschlag") => page.getByRole("table", { name: `${titel} ${JAHR}` });

async function loeschen(page: Page) {
  await page.getByRole("button", { name: "Plan löschen" }).click();
  const frage = page.getByRole("dialog", { name: `Plan ${JAHR} löschen?` });
  await mitServerAufrufen(page, () => frage.getByRole("button", { name: "Plan löschen" }).click());
}

test("Planung: Vorschlag ansehen, anlegen, nach dem Neuladen da, löschen", async ({ page }) => {
  await gehe(page, "/auswertungen");
  await page.locator(".page-head").getByRole("link", { name: "Planung" }).click();
  await expect(page).toHaveURL(/\/auswertungen\/planung$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Planung ${YEAR}`);

  await gehe(page, `/auswertungen/planung?jahr=${JAHR}`);
  await plan(page, "Vorschlag").getByRole("link", { name: "Raumkosten" }).click();
  const details = page.getByRole("region", { name: `Raumkosten · ${JAHR}` });
  // 500 € netto im Monat aus dem Grundbestand: Der Regler ändert daran nichts
  const miete = details.getByRole("row", { name: /Büromiete Hafenstraße/ });
  await expect(miete).toContainText("6.000,00 €");
  await page.getByLabel("Veränderung in %").fill("10");
  await mitServerAufrufen(page, () => page.getByLabel("Veränderung in %").press("Enter"));
  await expect(page).toHaveURL(/regler=1000/);
  await expect(miete).toContainText("6.000,00 €");

  await mitServerAufrufen(page, () => page.getByRole("button", { name: "Plan anlegen" }).click());
  await expect(page.getByRole("status").filter({ hasText: `Plan ${JAHR} angelegt.` })).toBeFocused();
  try {
    await expect(page.getByText(/^Angelegt aus Buchungen vom .*, Veränderung 10 %, verteilt wie bisher gebucht\.$/)).toBeVisible();
    await gehe(page, `/auswertungen/planung?jahr=${JAHR}`);
    await expect(page.getByRole("button", { name: "Plan anlegen" })).toHaveCount(0);
    await expect(plan(page, "Plan").getByRole("rowheader", { name: /Raumkosten/ })).toContainText("Dauerbelege");
  } finally {
    await loeschen(page);
  }
  await expect(page.getByRole("status").filter({ hasText: `Plan ${JAHR} gelöscht.` })).toBeFocused();
  await expect(page.getByRole("button", { name: "Plan anlegen" })).toBeVisible();
});

test("Planung: Eine Veränderung direkt vor dem Klick wird erst gerechnet, nicht mit dem alten Stand gespeichert", async ({ page }) => {
  await gehe(page, `/auswertungen/planung?jahr=${JAHR}`);
  await page.getByLabel("Veränderung in %").fill("50");
  await page.getByRole("button", { name: "Plan anlegen" }).click();
  await expect(page.getByText(/^Noch nicht angelegt/)).toBeVisible();
  await expect(page).toHaveURL(/regler=5000/);
  await expect(page.getByRole("button", { name: "Plan löschen" })).toHaveCount(0);
});

test("Planung: ungültige Veränderung meldet das Feld, der Vorschlag bleibt", async ({ page }) => {
  await gehe(page, `/auswertungen/planung?jahr=${JAHR}`);
  const feld = page.getByLabel("Veränderung in %");
  await feld.fill("-120");
  await feld.press("Enter");
  await expect(page.getByText("Trag Prozent von −100 bis 1000 ein, etwa 5 oder −10.")).toBeVisible();
  await expect(feld).toHaveAttribute("aria-invalid", "true");
  await expect(page).not.toHaveURL(/regler=/);

  // Direkt aus dem Feld auf „Plan anlegen“: Der Fokus geht zurück ins Feld, und die Vorgaben haben sich nicht geändert
  await feld.fill("-120");
  await page.getByRole("button", { name: "Plan anlegen" }).click();
  await expect(feld).toBeFocused();
  await expect(feld).toHaveAccessibleDescription(/^Trag Prozent von −100 bis 1000 ein/);
  await expect(page.getByText(/^Noch nicht angelegt/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Plan löschen" })).toHaveCount(0);
});

for (const modus of ["hell", "dunkel"] as const)
  test(`Planung am Handy (${modus}): Monate stehen in der geöffneten Zeile, nichts ragt hinaus`, async ({ page }) => {
    await page.addInitScript((m) => localStorage.setItem("haben-modus", m), modus);
    await page.setViewportSize(HANDY);
    await gehe(page, `/auswertungen/planung?jahr=${JAHR}&zeile=raum`);
    await expect(plan(page, "Vorschlag").getByRole("columnheader", { name: "Januar" })).toHaveCount(0);
    const monate = page.getByRole("table", { name: "Je Monat" });
    await expect(monate.getByRole("rowheader")).toHaveCount(12);
    // Die Zeilen füllen die Karte, nicht nur die Box um die Tabelle: Sie ist auch dann breit, wenn die Zeilen schmal bleiben
    const breite = async (el: Locator) => (await el.boundingBox())!.width;
    const karte = await breite(page.getByRole("region", { name: `Raumkosten · ${JAHR}` }).locator("h2"));
    for (const name of ["Je Monat", "Woraus Raumkosten besteht"])
      expect(await breite(page.getByRole("table", { name }).locator("tbody tr").first()), name).toBeCloseTo(karte, 0);
    // Auch das Ergebnis hat seine Monate, die Spalten dafür fehlen am Handy
    await plan(page, "Vorschlag").getByRole("link", { name: "Ergebnis ohne Umsatzsteuer" }).click();
    await expect(page.getByRole("region", { name: `Ergebnis ohne Umsatzsteuer · ${JAHR}` }).getByRole("rowheader")).toHaveCount(12);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(await axeVerstoesse(page)).toEqual([]);
  });
