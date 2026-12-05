import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { currentYear } from "./daten.ts";
import { einrichten, gehe } from "./einrichtung.ts";

test("GbR einrichten, Schlüssel speichern und eine Einlage in der Feststellung ausweisen", async ({ page }) => {
  await einrichten(page);
  const firma = page.getByRole("form", { name: "Firmendaten" });
  await firma.getByLabel("Name", { exact: true }).fill("Testgesellschaft GbR");
  await firma.getByLabel("Rechtsform").selectOption("gbr");
  await firma.getByRole("button", { name: "Speichern", exact: true }).click();
  await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();

  const year = currentYear();
  await gehe(page, `/jahreserklaerung/${year}`);
  await expect(page.getByRole("heading", { name: "Anlage EÜR", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Einkommensteuererklärung/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /Anlage EÜR übermitteln/ })).toHaveCount(0);
  // Gleiche Teile kündigt die Seite erst ab zwei Gesellschaftern an; mit weniger schreibt der Vermerk sie nicht fest (#639)
  const gleicheTeile = page.getByText(/Vermerk der Anlage EÜR gleiche Teile fest/);
  await expect(page.getByText(/Erfasse mindestens zwei Gesellschafter/)).toBeVisible();
  await expect(gleicheTeile).toHaveCount(0);
  await page.getByText("Gesellschafter erfassen oder Namen berichtigen", { exact: true }).click();
  const partner = page.getByRole("form", { name: "Gesellschafter speichern" });
  for (const [number, name] of [
    ["1", "Testperson A"],
    ["2", "Testperson B"],
  ] as const) {
    await partner.getByLabel("Beteiligtennummer").fill(number);
    await partner.getByLabel("Name").fill(name);
    await partner.getByRole("button", { name: "Gesellschafter speichern" }).click();
    await expect(partner.getByText("Gesellschafter gespeichert.")).toBeVisible();
  }
  // Erst wenn die Seite beide Gesellschafter kennt (das Feld des Schlüssels trägt ihren Namen), ist Nummer 2 vergeben;
  // die Meldung „gespeichert“ steht vom ersten Speichern noch da
  const schluesselFeld = (name: string) => page.getByLabel(`Verhältniszahl für 2 · ${name}`, { exact: true });
  await expect(schluesselFeld("Testperson B")).toHaveCount(1);
  await expect(gleicheTeile).toBeVisible();
  // Eine vergebene Nummer fragt vor dem Umbenennen nach, auch mit Enter (#639)
  await partner.getByLabel("Beteiligtennummer").fill("2");
  await partner.getByLabel("Name").fill("Testperson C");
  await partner.getByLabel("Name").press("Enter");
  const rueckfrage = page.getByRole("dialog", { name: "Gesellschafter 2 umbenennen?" });
  await expect(rueckfrage).toContainText("Testperson B");
  await rueckfrage.getByRole("button", { name: "Abbrechen" }).click();
  await expect(rueckfrage).toHaveCount(0);
  await expect(partner.getByLabel("Name")).toHaveValue("Testperson C");
  await expect(schluesselFeld("Testperson B")).toHaveCount(1);
  for (const [bisher, neu] of [
    ["Testperson B", "Testperson C"],
    ["Testperson C", "Testperson B"],
  ] as const) {
    await partner.getByLabel("Beteiligtennummer").fill("2");
    await partner.getByLabel("Name").fill(neu);
    await partner.getByRole("button", { name: "Gesellschafter speichern" }).click();
    await expect(rueckfrage).toContainText(bisher);
    await rueckfrage.getByRole("button", { name: "Umbenennen" }).click();
    await expect(schluesselFeld(neu)).toHaveCount(1);
  }
  await page.getByText(`Verteilungsschlüssel ${year}`, { exact: true }).click();
  await page.getByLabel(/Verhältniszahl für 1/).fill("1");
  await page.getByLabel(/Verhältniszahl für 2/).fill("2");
  await page.getByRole("button", { name: "Verteilung speichern" }).click();
  await expect(page.getByRole("row", { name: /Testperson A.*1\/3/ })).toBeVisible();
  await expect(gleicheTeile).toHaveCount(0);

  await gehe(page, "/kasse");
  const kasse = page.getByRole("form", { name: "Kassenbuchung eintragen" });
  await kasse.getByLabel("Gesellschafter").selectOption("2");
  await kasse.getByLabel("Betrag (€)").fill("50,00");
  await kasse.getByRole("button", { name: "Buchen", exact: true }).click();
  await expect(page.getByText(/Einlage über 50,00/)).toBeVisible();

  await gehe(page, `/jahreserklaerung/${year}`);
  await expect(page.getByRole("row", { name: /Testperson B/ })).toContainText("50,00");
  const wait = page.waitForEvent("download");
  await page.getByRole("button", { name: "CSV herunterladen" }).click();
  const download = await wait;
  expect(download.suggestedFilename()).toBe(`Feststellung-${year}.csv`);
  expect(await readFile((await download.path())!, "utf8")).toContain(`${year};2;Testperson B;2;3;0,00;50,00;0,00`);
});
