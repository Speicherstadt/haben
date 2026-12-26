import { expect, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { type Kontakt, kontaktAnlegen } from "./einrichtung.ts";

/*
 * Unterlagen am Kontakt (#4066, docs/kontakte.md): hochladen, öffnen, herunterladen, umbenennen und löschen. Solange eine da
 * ist, lässt sich der Kontakt nicht löschen; am Ende löscht der Test seinen eigenen Kontakt.
 */

test.use({ storageState: SESSION });

const KUNDE: Kontakt = { name: "ZZZ Unterlagen Handel GmbH", street: "Bahnhofstraße 9", zip: "89073", city: "Ulm" };
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.7\n% ${name}\n%%EOF`) });

test("Unterlage hochladen, öffnen, umbenennen und löschen", async ({ page }) => {
  await kontaktAnlegen(page, KUNDE);
  const karte = page.getByRole("region", { name: "Unterlagen", exact: true });
  const hinzufuegen = karte.getByRole("button", { name: "Unterlage hinzufügen" });
  const kontaktLoeschen = page.getByRole("button", { name: "Löschen", exact: true });
  await expect(karte.getByText("Noch keine Unterlage.")).toBeVisible();
  await expect(kontaktLoeschen).toBeVisible();

  // Ohne Datei: Meldung am Feld
  await hinzufuegen.click();
  const neu = page.getByRole("dialog", { name: "Unterlage hinzufügen" });
  await neu.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(neu.getByText("Datei fehlt.")).toBeVisible();

  // Der Dateiname wird zur Bezeichnung, eine getippte bleibt bei einer anderen Datei stehen
  const bezeichnung = neu.getByLabel("Bezeichnung");
  await neu.getByLabel("Datei").setInputFiles(pdf("Rahmenvertrag.pdf"));
  await expect(bezeichnung).toHaveValue("Rahmenvertrag");
  await bezeichnung.fill("Wartungsvertrag");
  await neu.getByLabel("Datei").setInputFiles(pdf("Wartung 2026.pdf"));
  await expect(bezeichnung).toHaveValue("Wartungsvertrag");
  await neu.getByLabel("Datum").fill("01.03.2026");
  await neu.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(neu).toBeHidden();
  await expect(hinzufuegen).toBeFocused();
  await expect(karte.getByText(/^01\.03\.2026 · Wartung 2026\.pdf/)).toBeVisible();
  await expect(kontaktLoeschen).toHaveCount(0);

  // Dieselbe Datei nimmt der Kontakt nur einmal; der Dialog bleibt mit der Meldung offen
  await hinzufuegen.click();
  await neu.getByLabel("Datei").setInputFiles(pdf("Wartung 2026.pdf"));
  await neu.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(neu.getByText("Diese Datei liegt schon am Kontakt, als „Wartungsvertrag“.")).toBeVisible();
  await neu.getByRole("button", { name: "Abbrechen" }).click();

  const link = karte.getByRole("link", { name: /^Wartungsvertrag \(/ });
  const adresse = (await link.getAttribute("href"))!;
  const datei = await page.request.get(adresse);
  expect(datei.headers()["content-disposition"]).toMatch(/^inline/);
  expect((await datei.body()).toString()).toBe(pdf("Wartung 2026.pdf").buffer.toString());
  expect((await page.request.get(`${adresse}?download`)).headers()["content-disposition"]).toMatch(/^attachment/);

  await karte.getByRole("button", { name: "Wartungsvertrag ändern" }).click();
  const aendern = page.getByRole("dialog", { name: "Unterlage ändern" });
  await aendern.getByLabel("Bezeichnung").fill("AVV");
  await aendern.getByRole("button", { name: "Speichern" }).click();
  await expect(aendern).toBeHidden();
  await expect(karte.getByRole("button", { name: "AVV ändern" })).toBeFocused();
  // Das Datum bleibt, wenn nur die Bezeichnung neu ist
  await expect(karte.getByText(/^01\.03\.2026 · Wartung 2026\.pdf/)).toBeVisible();

  await karte.getByRole("button", { name: "AVV löschen" }).click();
  const rueckfrage = page.getByRole("dialog", { name: "Unterlage „AVV“ löschen?" });
  await expect(rueckfrage).toContainText("§ 147 AO");
  // Scheitert das Löschen, steht der Grund an der Unterlage (wie bei den Notizen)
  await page.route(/_serverFn/, (route) => (route.request().method() === "POST" ? route.abort() : route.fallback()));
  await rueckfrage.getByRole("button", { name: "Löschen" }).click();
  await expect(karte.locator(".history-row", { hasText: "AVV" }).getByRole("alert")).toBeVisible();
  await page.unroute(/_serverFn/);
  await karte.getByRole("button", { name: "AVV löschen" }).click();
  await rueckfrage.getByRole("button", { name: "Löschen" }).click();
  await expect(karte.getByText("Unterlage „AVV“ gelöscht.")).toBeFocused();
  expect((await page.request.get(adresse)).status()).toBe(404);

  await kontaktLoeschen.click();
  await page.getByRole("dialog").getByRole("button", { name: "Löschen" }).click();
  await expect(page).toHaveURL(/\/kontakte(\?|$)/);
});
