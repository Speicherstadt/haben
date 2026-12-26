import { expect, type Locator, type Page } from "@playwright/test";
import { bilder } from "./warten.ts";

/** Gemeinsames zur Karte „Layouts“ (Einstellungen › Beleggestaltung) für layouts.spec.ts und gestaltung-layouts.spec.ts */

export const karte = (p: Page) => p.getByRole("region", { name: "Layouts", exact: true });
export const hochladen = (p: Page) => karte(p).getByRole("form", { name: "Layout hochladen" });
/** Meldung nach dem Hochladen; der Hinweis „Keine Gewähr“ steht immer darüber */
export const meldung = (p: Page) => hochladen(p).locator(".banner:not(.banner-warn)");

export async function datei(page: Page, name: string, inhalt: string) {
  await hochladen(page).getByLabel("Name").fill(name);
  await hochladen(page)
    .getByLabel("Typst-Datei")
    .setInputFiles({ name: `${name}.typ`, mimeType: "text/plain", buffer: Buffer.from(inhalt) });
  await hochladen(page).getByRole("button", { name: "Prüfen und speichern" }).click();
}

/** Die Liste der eigenen Layouts samt ihrer Meldung */
export const eigene = (p: Page) => karte(p).getByRole("region", { name: "Eigene Layouts" });

/** Ihre Meldung nach einer Aktion; solange Haben ein Layout setzt, steht daneben noch ein Statusbereich */
export const erledigt = (p: Page, text: string) => karte(p).getByRole("status").filter({ hasText: text });

/** Mit der Tastatur über einen `UploadButton`: Nur so hat der Knopf vor dem Hochladen den Fokus */
export async function dateiWaehlen(page: Page, knopf: Locator, inhalt: string) {
  const [auswahl] = await Promise.all([page.waitForEvent("filechooser"), knopf.press("Enter")]);
  await auswahl.setFiles({ name: "layout.typ", mimeType: "text/plain", buffer: Buffer.from(inhalt) });
}

/** Erst nach zwei Bildern: Einem Knopf, der gesperrt wird oder verschwindet, nimmt Chromium den Fokus erst beim nächsten Zeichnen */
export async function fokusAuf(page: Page, element: Locator) {
  await expect(element).toBeVisible();
  await bilder(page);
  await expect(element).toBeFocused();
}

/** Löscht ein eigenes Layout mit der Tastatur; `loeschen` wartet auch, bis es weg ist */
export async function loeschenDruecken(page: Page, name: string) {
  await eigene(page)
    .getByRole("button", { name: `${name} löschen`, exact: true })
    .press("Enter");
  await page
    .getByRole("dialog", { name: `Layout „${name}“ löschen?` })
    .getByRole("button", { name: "Layout löschen" })
    .press("Enter");
}
export async function loeschen(page: Page, name: string) {
  await loeschenDruecken(page, name);
  await expect(karte(page).getByRole("button", { name: `${name} löschen`, exact: true })).toHaveCount(0);
}

export const OHNE_PFLICHTANGABEN = "#let d = json(bytes(sys.inputs.data))\n= #d.title";
export const startvorlage = async (page: Page) => (await page.request.get("/api/belegvorlagen?datei=start&art=beleg")).text();

/** Hält die Server-Funktionen an, bis die zurückgegebene Funktion aufgerufen wird: So lange prüft Haben das Layout */
export async function serverAnhalten(page: Page): Promise<() => void> {
  let weiter = () => {};
  const warten = new Promise<void>((resolve) => (weiter = resolve));
  await page.route("**/_serverFn/**", async (route) => {
    await warten;
    await route.continue();
  });
  return weiter;
}
