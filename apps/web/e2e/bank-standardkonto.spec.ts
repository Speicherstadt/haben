import { expect, type Page, test } from "@playwright/test";
import { databaseUrlFuer, portFuer } from "./durchlaeufe.ts";
import { axeVerstoesse, durchlaufSeite, einrichten } from "./einrichtung.ts";
import { gehe } from "./warten.ts";

/**
 * Standardkonto der Bankseite (#3755): Ohne Wahl zeigt „Bank“ alle Konten, mit Wahl unter Einstellungen › Bank das gewählte;
 * die Adresse geht vor. Stilllegen und Ausschließen nehmen die Wahl zurück. „Umsätze importieren“ der Schnellsuche führt
 * auch unter „Alle Konten“ zum Dateiimport.
 */

const DURCHLAUF = "bank-standardkonto";
const ACTOR = "system:bank-standardkonto-e2e";

let page: Page;
let pageErrors: string[];

async function kontenAnlegen() {
  const url = databaseUrlFuer(DURCHLAUF);
  if (!new URL(url).pathname.endsWith("bank_standardkonto_e2e")) throw new Error("Eigene E2E-Datenbank fehlt.");
  Object.assign(process.env, {
    DATABASE_URL: url,
    BETTER_AUTH_URL: `http://localhost:${portFuer(DURCHLAUF)}`,
    BETTER_AUTH_SECRET: "e2e-geheimnis-mindestens-zweiunddreissig-zeichen",
    HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  });
  const bank = await import("../src/server/modules/bank/index.ts");
  await bank.createAccount(ACTOR, { name: "Depot-Verrechnung", iban: "DE45 1203 0000 1234 5678 90" });
  await bank.createAccount(ACTOR, { name: "Geschäftskonto", iban: "DE89 3704 0044 0532 0130 00" });
  await bank.createProviderAccount(ACTOR, { name: "PayPal", provider: "paypal" });
}

const kachel = (name: string) => page.getByRole("navigation", { name: "Konten" }).getByRole("link", { name });
const gewaehlt = async (name: string) => expect(kachel(name)).toHaveAttribute("aria-current", "page");

async function zeilenAktion(konto: string, punkt: string) {
  await gehe(page, "/einstellungen?bereich=bank");
  await page.getByRole("button", { name: `Weitere Aktionen für ${konto}` }).click();
  await page.getByRole("menuitem", { name: punkt }).click();
}

const zeile = (konto: string) => page.getByRole("row").filter({ hasText: konto });
const KENNZEICHEN = "Wird beim Öffnen von Bank gezeigt";

async function alsStandard(konto: string) {
  await zeilenAktion(konto, "Beim Öffnen von Bank zeigen");
  await expect(zeile(konto)).toContainText(KENNZEICHEN);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser));
  await einrichten(page);
  await kontenAnlegen();
});

test.afterAll(async () => {
  const { closeDatabase } = await import("../src/server/db/index.ts");
  await closeDatabase();
  await page.context().close();
});

test("ohne Wahl zeigt „Bank“ alle Konten", async () => {
  await gehe(page, "/bank");
  await gewaehlt("Alle Konten");
});

test("„Umsätze importieren“ fragt unter „Alle Konten“ nach dem Konto und öffnet die Dateiauswahl", async () => {
  await gehe(page, "/bank?neu=1");
  const dialog = page.getByRole("dialog", { name: "Datei importieren" });
  await dialog.getByLabel("Konto").selectOption({ label: "Geschäftskonto" });
  const [auswahl] = await Promise.all([page.waitForEvent("filechooser"), dialog.getByRole("button", { name: "Weiter" }).click()]);
  expect(auswahl.isMultiple()).toBe(true);
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/neu=1/);
});

test("das gewählte Konto ist beim nächsten Öffnen ausgewählt, die Adresse geht vor", async () => {
  await alsStandard("Geschäftskonto");
  await gehe(page, "/bank");
  await gewaehlt("Geschäftskonto");
  await gehe(page, "/bank?konto=alle");
  await gewaehlt("Alle Konten");
  await kachel("Depot-Verrechnung").click();
  await gewaehlt("Depot-Verrechnung");
});

test("auch ein Zahlungsdienstleister lässt sich wählen und zurücknehmen", async () => {
  await alsStandard("PayPal");
  await expect(zeile("Geschäftskonto")).not.toContainText(KENNZEICHEN);
  await gehe(page, "/bank");
  await gewaehlt("PayPal");
  await zeilenAktion("PayPal", "Beim Öffnen alle Konten zeigen");
  await expect(zeile("PayPal")).not.toContainText(KENNZEICHEN);
  await gehe(page, "/bank");
  await gewaehlt("Alle Konten");
});

test("Menü und Kennzeichnung am Handy, hell und dunkel, ohne axe-Verstöße", async () => {
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 375, height: 812 });
  await alsStandard("Geschäftskonto");
  for (const modus of ["hell", "dunkel"]) {
    // Modus setzen und neu laden: Während des Umschaltens laufen die Übergänge noch, und axe mäße Zwischenfarben
    await page.evaluate((m) => localStorage.setItem("haben-modus", m), modus);
    await gehe(page, "/einstellungen?bereich=bank");
    await expect(zeile("Geschäftskonto")).toContainText(KENNZEICHEN);
    await page.getByRole("button", { name: "Weitere Aktionen für Geschäftskonto" }).click();
    await expect(page.getByRole("menuitem", { name: "Beim Öffnen alle Konten zeigen" })).toBeVisible();
    await page.keyboard.press("Escape");
    expect(await axeVerstoesse(page), `Verbindungen ${modus}`).toEqual([]);
  }
  await page.evaluate(() => localStorage.removeItem("haben-modus"));
  await page.setViewportSize(desktop);
});

test("nach dem Stilllegen des Standardkontos zeigt „Bank“ wieder alle Konten", async () => {
  await zeilenAktion("Geschäftskonto", "Konto stilllegen …");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /stilllegen/i }).click();
  await expect(dialog).toBeHidden();
  await gehe(page, "/bank");
  await gewaehlt("Alle Konten");
});

test("nach dem Ausschließen des Standardkontos zeigt „Bank“ wieder alle Konten", async () => {
  await alsStandard("Depot-Verrechnung");
  await zeilenAktion("Depot-Verrechnung", "Gehört nicht zu dieser Firma …");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /ausschließen/i }).click();
  await expect(dialog).toBeHidden();
  await gehe(page, "/bank");
  await gewaehlt("Alle Konten");
  expect(pageErrors).toEqual([]);
});
