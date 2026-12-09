import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { durchlaufSeite, einrichten } from "./einrichtung.ts";
import { gehe } from "./warten.ts";

test("Bestehendes Einzelunternehmen als e.K. führen, Privatkonten und EÜR behalten", async ({ browser }) => {
  const { page, pageErrors } = await durchlaufSeite(browser);
  await einrichten(page);
  await gehe(page, "/kasse");
  const kasse = page.getByRole("form", { name: "Kassenbuchung eintragen" });
  await kasse.getByLabel("Betrag (€)").fill("50,00");
  await kasse.getByRole("button", { name: "Buchen", exact: true }).click();
  await expect(page.getByText(/Einlage über 50,00/)).toBeVisible();
  await gehe(page, "/einstellungen?bereich=firma");
  const firma = page.getByRole("form", { name: "Firmendaten" });
  const rechtsform = firma.getByLabel("Rechtsform", { exact: true });
  await expect(rechtsform).toBeEnabled();
  await rechtsform.selectOption("ek");
  await expect(rechtsform.locator('option[value="gmbh"]')).toBeDisabled();
  await expect(rechtsform.locator('option[value="gbr"]')).toBeDisabled();
  await firma.getByLabel("Firma laut Handelsregister").fill("Mustermann Werkzeug e.Kfr.");
  await firma.getByLabel("Ort der Handelsniederlassung").fill("Regensburg");
  await firma.getByLabel("Registergericht").fill("Amtsgericht Regensburg");
  await firma.getByLabel("Registernummer").fill("HRA 12345");
  await expect(firma.getByLabel("Geschäftsführer", { exact: true })).toHaveCount(0);
  await firma.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();
  await page.reload();
  await expect(rechtsform).toHaveValue("ek");
  await expect(firma.getByLabel("Firma laut Handelsregister")).toHaveValue("Mustermann Werkzeug e.Kfr.");
  await expect(firma.getByLabel("Einkunftsart")).toHaveValue("gewerbe");
  for (const modus of ["hell", "dunkel"]) {
    await page.addInitScript((m) => localStorage.setItem("haben-modus", m), modus);
    for (const [groesse, width, height] of [
      ["desktop", 1280, 950],
      ["handy", 375, 812],
    ] as const) {
      await page.setViewportSize({ width, height });
      await gehe(page, "/einstellungen?bereich=firma");
      if (!(await firma.getByLabel("Registergericht").isVisible())) await firma.getByText("Handelsregister", { exact: true }).click();
      await expect(firma.getByLabel("Registernummer")).toHaveValue("HRA 12345");
      // Das Öffnen des Registers scrollt; am Seitenanfang verdeckt der feste mobile Kopf kein Feld für axe.
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await page.screenshot({ path: test.info().outputPath(`firma-${modus}-${groesse}-nachher.png`), fullPage: true });
      expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze()).violations).toEqual([]);
    }
  }
  await gehe(page, "/einstellungen?bereich=persoenlich");
  await expect(page.getByRole("heading", { name: "Steuerpflichtige Person" })).toBeVisible();
  await gehe(page, "/auswertungen");
  await expect(page.getByRole("heading", { name: /Einnahmen-Überschuss-Rechnung/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "EÜR als CSV" })).toBeVisible();
  await gehe(page, "/kasse");
  await expect(page.getByRole("region", { name: "Kassenbuch", exact: true })).toContainText("50,00");
  expect(pageErrors).toEqual([]);
  await page.close();
});
