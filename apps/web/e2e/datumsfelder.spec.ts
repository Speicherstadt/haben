import { expect, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { gehe } from "./warten.ts";

/**
 * Datumsfelder sind `DatumFeld`, kein `<input type="date">`: Das hielt in Chrome unter Android rechts Platz für einen Pfeil
 * frei, den `appearance: none` ausblendete, und schnitt im schmalen Feld das Datum ab. Mit der Sitzung aus app.spec.ts
 * (Projekt „mit-daten“).
 */

test.use({ storageState: SESSION });

test("Datumsfeld ist so hoch wie sein Nachbar und zeigt das Datum deutsch", async ({ page }) => {
  await gehe(page, "/rechnungen/neu");
  const nachbar = await page.getByLabel("Zahlungsziel in Tagen").boundingBox();
  const feld = page.getByLabel("Rechnungsdatum");
  await feld.fill("3.11.2026");
  await feld.blur();
  await expect(feld).toHaveValue("03.11.2026");
  expect((await feld.boundingBox())?.height).toBe(nachbar?.height);
});

test("bei 320px steht das ganze Datum im Zeitraum, der Kalender wählt per Tastatur", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 812 });
  await gehe(page, "/belege?von=2026-11-03&bis=2026-12-24");
  await page.getByRole("button", { name: /bis/ }).click();
  const von = page.getByLabel("Von", { exact: true });
  await expect(von).toHaveValue("03.11.2026");
  // Der Text endet vor dem Knopf: nichts rollt im Feld, nichts liegt darunter
  const passt = await von.evaluate((el: HTMLInputElement) => {
    const knopf = el.parentElement?.querySelector("button")?.getBoundingClientRect();
    const stil = getComputedStyle(el);
    const textEnde = el.getBoundingClientRect().right - Number.parseFloat(stil.paddingRight);
    return el.scrollWidth <= el.clientWidth && knopf !== undefined && textEnde <= knopf.left;
  });
  expect(passt).toBe(true);

  await page.getByRole("button", { name: "Kalender öffnen" }).first().click();
  const blatt = page.getByRole("dialog", { name: "Von wählen" });
  await expect(blatt.getByRole("button", { name: "Dienstag, 3. November 2026" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(blatt).toBeHidden();
  await expect(von).toHaveValue("04.11.2026");
  await expect(von).toBeFocused();
});

test("ein Text, der kein Datum ist, bleibt stehen, meldet sich am Feld und hält das Absenden auf", async ({ page }) => {
  await gehe(page, "/belege?von=2026-11-03&bis=2026-12-24");
  await page.getByRole("button", { name: /bis/ }).click();
  const von = page.getByLabel("Von", { exact: true });
  await von.fill("31.04.2026");
  await von.press("Tab");
  await expect(von).toHaveValue("31.04.2026");
  await expect(von).toHaveAttribute("aria-invalid", "true");
  await expect(von).toHaveAccessibleDescription(/^Trag ein gültiges Datum als TT\.MM\.JJJJ ein/);
  await page.getByRole("button", { name: "Anzeigen" }).click();
  await expect(von).toBeFocused();
  expect(new URL(page.url()).searchParams.get("von")).toBe("2026-11-03");
  // Sobald der Text ein Tag ist, verschwindet die Meldung
  await von.fill("01.11.2026");
  await expect(von).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText(/Trag ein gültiges Datum/)).toHaveCount(0);
});

test("Formular mit Prüfung beim Absenden speichert nicht mit dem alten Datum", async ({ page }) => {
  await gehe(page, "/rechnungen/neu");
  const feld = page.getByLabel("Rechnungsdatum");
  await feld.fill("abc");
  await page.getByLabel("Zahlungsziel in Tagen").fill("21");
  await page.getByRole("button", { name: "Speichern", exact: true }).first().click();
  await expect(feld).toBeFocused();
  await expect(feld).toHaveValue("abc");
  await expect(feld).toHaveAccessibleDescription(/Trag ein gültiges Datum als TT\.MM\.JJJJ ein/);
  await expect(page).toHaveURL(/\/rechnungen\/neu$/);
});

test("ein getippter Tag außerhalb der Grenzen meldet sich beim Verlassen am Feld", async ({ page }) => {
  await gehe(page, "/buchungen/neu");
  const feld = page.getByLabel("Datum", { exact: true });
  await feld.fill("31.12.2099");
  await feld.press("Tab");
  await expect(feld).toHaveAttribute("aria-invalid", "true");
  await expect(feld).toHaveAccessibleDescription(/^Wähle einen Tag bis zum \d\d\.\d\d\.\d{4}\.$/);
});

test("der Monatstitel springt über das Monatsraster zu Jahr und Monat", async ({ page }) => {
  await gehe(page, "/rechnungen/neu");
  const feld = page.getByLabel("Rechnungsdatum");
  await feld.fill("15.06.2026");
  await page.locator(".datumfeld", { has: feld }).getByRole("button", { name: "Kalender öffnen" }).click();
  const kalender = page.getByRole("dialog", { name: "Rechnungsdatum wählen" });
  await expect(kalender.getByRole("button", { name: "Montag, 15. Juni 2026" })).toBeFocused();
  const titel = kalender.getByRole("button", { name: "Juni 2026, Monat und Jahr wählen" });
  await titel.focus();
  await page.keyboard.press("Enter");
  // Das Raster der Monatsauswahl: der gezeigte Monat gewählt und im Fokus, das Jahr mit Pfeilen
  const monate = kalender.getByRole("group", { name: "Monat und Jahr wählen" });
  await expect(monate.getByRole("button", { name: "Juni 2026", exact: true })).toBeFocused();
  await expect(monate.getByRole("button", { name: "Juni 2026", exact: true })).toHaveAttribute("aria-pressed", "true");
  // Esc führt zurück zu den Tagen, nicht aus dem Kalender
  await page.keyboard.press("Escape");
  await expect(kalender).toBeVisible();
  await expect(titel).toBeFocused();
  await page.keyboard.press("Enter");
  await monate.getByRole("button", { name: "Vorheriges Jahr" }).click();
  await monate.getByRole("button", { name: "März 2025", exact: true }).click();
  await expect(kalender.getByRole("button", { name: "Samstag, 15. März 2025" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(kalender).toBeHidden();
  await expect(feld).toHaveValue("15.03.2025");

  // Am Handy im Blatt, mit derselben Bedienung
  await page.setViewportSize({ width: 375, height: 812 });
  await page.locator(".datumfeld", { has: feld }).getByRole("button", { name: "Kalender öffnen" }).click();
  const blatt = page.getByRole("dialog", { name: "Rechnungsdatum wählen" });
  await blatt.getByRole("button", { name: "März 2025, Monat und Jahr wählen" }).click();
  await blatt.getByRole("button", { name: "Nächstes Jahr" }).click();
  await blatt.getByRole("button", { name: "Januar 2026", exact: true }).click();
  await blatt.getByRole("button", { name: "Donnerstag, 15. Januar 2026" }).click();
  await expect(blatt).toBeHidden();
  await expect(feld).toHaveValue("15.01.2026");
});
