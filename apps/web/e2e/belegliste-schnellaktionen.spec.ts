import { expect, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { axeVerstoesse } from "./einrichtung.ts";
import { HANDY, LAPTOP } from "./kopfzeile.ts";
import { gehe } from "./warten.ts";

/** Schnellaktionen (Herunterladen, Drucken, ⋯-Menü) in den Beleglisten (#3468) */

test.use({ storageState: SESSION, viewport: LAPTOP });

test("Rechnungsliste zeigt Schnellaktionen am Desktop und öffnet das ⋯-Menü per Tastatur", async ({ page }) => {
  await gehe(page, "/rechnungen");
  const zeile = page.locator(".doc-wrap:has(> .zeilen-aktionen)").first();
  await expect(zeile).toBeVisible();

  const download = zeile.getByRole("link", { name: /^PDF herunterladen:/ });
  const drucken = zeile.getByRole("link", { name: /^Drucken:/ });
  const menueKnopf = zeile.getByRole("button", { name: /^Weitere Aktionen:/ });

  await expect(download).toBeVisible();
  await expect(download).toHaveAttribute("href", /\?download$/);
  await expect(drucken).toBeVisible();
  await expect(drucken).toHaveAttribute("target", "_blank");
  await expect(drucken).toHaveAttribute("rel", "noopener noreferrer");

  // Menü per Tastatur öffnen, Eintrag prüfen und mit Escape schließen
  await menueKnopf.focus();
  await page.keyboard.press("ArrowDown");
  const menue = zeile.getByRole("menu");
  await expect(menue).toBeVisible();
  await expect(menue.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menue).toBeHidden();
  await expect(menueKnopf).toBeFocused();

  expect(await axeVerstoesse(page)).toEqual([]);
});

test("Rechnungsliste bündelt Schnellaktionen am Handy im ⋯-Menü ohne Überlauf", async ({ page }) => {
  await page.setViewportSize(HANDY);
  await gehe(page, "/rechnungen");
  const zeile = page.locator(".doc-wrap:has(> .zeilen-aktionen)").first();
  await expect(zeile).toBeVisible();

  await expect(zeile.locator(".zeilen-aktionen-direkt").first()).toBeHidden();
  const menueKnopf = zeile.getByRole("button", { name: /^Aktionen:/ });
  await expect(menueKnopf).toBeVisible();

  await menueKnopf.click();
  const menue = zeile.getByRole("menu");
  await expect(menue).toBeVisible();
  await expect(menue.getByRole("menuitem", { name: "PDF herunterladen" })).toBeVisible();
  await expect(menue.getByRole("menuitem", { name: /Drucken/ })).toBeVisible();

  const ueberlauf = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(ueberlauf).toBe(false);
});

test("Alle vier Beleglisten bleiben hell und dunkel ohne horizontalen Überlauf", async ({ page }) => {
  for (const pfad of ["/rechnungen", "/angebote", "/auftragsbestaetigungen", "/lieferscheine"]) {
    await gehe(page, pfad);
    for (const mode of ["light", "dark"]) {
      await page.evaluate((m) => {
        document.documentElement.dataset.mode = m;
      }, mode);
      const ueberlauf = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      expect(ueberlauf, `${pfad} (${mode})`).toBe(false);
    }
  }
});
