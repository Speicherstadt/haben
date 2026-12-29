import { expect, type Page } from "@playwright/test";
import { USER } from "./daten.ts";
import { fragenUeberspringen, SETUP_CODE } from "./einrichtung.ts";
import { gehe } from "./warten.ts";

/** Konto und Firmendaten einer GmbH in Bremen für die Durchläufe rueckfragen und rueckfragen-einstellungen */
export async function gmbhEinrichten(page: Page): Promise<void> {
  await gehe(page, "/");
  await page.getByLabel("Einrichtungscode").fill(SETUP_CODE);
  await page.getByLabel("Name").fill(USER.name);
  await page.getByLabel("E-Mail").fill(USER.email);
  await page.getByLabel(/Passwort/).fill(USER.password);
  await page.getByRole("button", { name: "Konto anlegen" }).click();
  await page.getByRole("link", { name: "Später" }).click();
  await fragenUeberspringen(page);
  const firma = page.getByRole("form", { name: "Firmendaten" });
  await firma.getByLabel("Name", { exact: true }).fill("Nordlicht Software GmbH");
  await firma.getByLabel("E-Mail", { exact: true }).fill("rechnung@nordlicht.example");
  await firma.getByRole("region", { name: "Anschrift", exact: true }).getByLabel("Straße und Hausnummer").fill("Hafenallee 3");
  await firma.getByRole("region", { name: "Anschrift", exact: true }).getByLabel("PLZ").fill("28217");
  await firma.getByRole("region", { name: "Anschrift", exact: true }).getByLabel("Ort").fill("Bremen");
  await firma.getByLabel("Bundesland").selectOption("HB");
  await firma.getByLabel(/^Steuernummer/).fill("60/145/12347");
  await firma.getByLabel("IBAN").fill("DE89370400440532013000");
  await firma.getByLabel("Rechtsform").selectOption("gmbh");
  await firma.getByLabel(/^Kontenrahmen/).selectOption("SKR04");
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Firmendaten gespeichert.")).toBeVisible();
}

/** Den Dialog mit einer Rückfrage finden und abbrechen; `page` als Funktion, weil die Seite erst in beforeAll entsteht */
export function rueckfragen(page: () => Page) {
  const rueckfrage = (titel: string) => page().getByRole("dialog", { name: titel, exact: true });
  async function abbrechen(titel: string) {
    await rueckfrage(titel).getByRole("button", { name: "Abbrechen", exact: true }).click();
    await expect(rueckfrage(titel)).toHaveCount(0);
  }
  return { rueckfrage, abbrechen };
}
