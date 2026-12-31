import { expect, type Page, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { abzugEinspielen } from "./abzug.ts";
import { receiptJpeg } from "./belegbild.ts";
import { kategorieFeld, nettoEintragen, positionHinzufuegen, umsatzsteuerWaehlen } from "./beleg-positionen.ts";
import { vorsteuerPruefen } from "./belege-vorsteuer.ts";
import { day, YEAR } from "./daten.ts";
import { databaseUrlFuer, type Durchlauf } from "./durchlaeufe.ts";
import { axeVerstoesse, belegLoeschen, bestaetigen, durchlaufSeite, ohneAxeVerstoesse, weitereAngabenOeffnen } from "./einrichtung.ts";
import { kategorieName, waehleEigenesKonto, waehleKategorie } from "./kategorie.ts";
import { gehe, serverAufrufe, warteAufHydrierung } from "./warten.ts";

/**
 * Abschnitt von belege-steuern (#1742) mit eigenem Server und eigener Datenbank, parallel zu den anderen Abschnitten:
 * „Ohne Vorsteuerabzug“, eigene Konten, Vorsteueranteile, Privatanteil, Leistungszeitraum, Teilleistungen und Buchen in eine abgegebene Voranmeldung. Beginnt mit
 * dem Abzug nach Einrichtung und Steuerdaten in belege-steuern.spec.ts (e2e/abzug.ts).
 */

const DURCHLAUF = "belege-steuern-vorsteuer" satisfies Durchlauf;

test.describe.configure({ mode: "serial" });

let page: Page;
let pageErrors: string[] = [];

test.beforeAll(async ({ browser }) => {
  ({ page, pageErrors } = await durchlaufSeite(browser, await abzugEinspielen("belege-steuern", DURCHLAUF)));
});

test.afterAll(async () => {
  await page.context().close();
});

const go = (path: string) => gehe(page, path);

test("Vorgabe „Ohne Vorsteuerabzug“: der Beleg folgt ihr und weicht gespeichert ab (#852)", async ({ browser }) => {
  // Vorgabe in den Firmendaten setzen
  await go("/einstellungen");
  const firma = page.getByRole("form", { name: "Firmendaten" });
  await firma.getByLabel("Ohne Vorsteuerabzug (steuerfreie Umsätze nach § 4 UStG)", { exact: true }).check();
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(firma.getByRole("status")).toContainText("Firmendaten gespeichert.");

  // Ein neuer Beleg übernimmt ohne eigene Angabe die Firmenvorgabe 0 %.
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "apotheke.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Linden-Apotheke") }]);
  await expect(page.getByText("apotheke.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /apotheke\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  const anteil = page.getByLabel("Abziehbare Vorsteuer in %", { exact: true });
  await expect(anteil).toHaveValue("");
  await expect(page.getByText(/Leer gilt die Firmenvorgabe von 0 %/)).toBeVisible();

  // Am Beleg abweichend voller Abzug: bleibt nach dem Speichern und Neuladen erhalten.
  await anteil.fill("100");
  const gespeichert = page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Speichern", exact: true }).click();
  expect((await gespeichert).ok()).toBe(true);
  await page.reload();
  await warteAufHydrierung(page);
  await expect(anteil).toHaveValue("100");

  // Aufräumen: Beleg löschen und Vorgabe zurücknehmen, damit spätere Tests regulär rechnen
  await belegLoeschen(page);
  // Danach steht Haben auf dem nächsten offenen Beleg oder in der Liste
  await page.waitForURL(/\/belege(\/[0-9a-f-]{36})?(\?.*)?$/);
  await go("/einstellungen");
  await firma.getByLabel("Ohne Vorsteuerabzug (steuerfreie Umsätze nach § 4 UStG)", { exact: true }).uncheck();
  await firma.getByRole("button", { name: "Speichern" }).click();
  await expect(firma.getByRole("status")).toContainText("Firmendaten gespeichert.");
});

test("Eigene Konten: anlegen, je Position wählen, buchen, archivieren (#270)", async ({ browser }) => {
  await go("/einstellungen?bereich=konten");
  const karte = page.getByRole("region", { name: "Eigene Konten", exact: true });
  const neu = karte.getByRole("form", { name: "Neues Konto" });
  await expect(karte).toContainText("Noch keine eigenen Konten.");
  // Der Knopf ist nicht gesperrt: Ein Druck ohne Angaben nennt die Fehler an den Feldern, der Fokus steht im ersten (#2110)
  const anlegen = neu.getByRole("button", { name: "Konto anlegen" });
  await anlegen.click();
  await expect(neu.getByLabel("Elternkategorie")).toBeFocused();
  await expect(neu.getByLabel("Elternkategorie")).toHaveAccessibleDescription(/Wähle die Elternkategorie\./);
  await expect(neu.getByLabel("Kontonummer")).toHaveAccessibleDescription(/vier Ziffern/);
  await expect(neu.getByLabel("Name", { exact: true })).toHaveAccessibleDescription(/Der Name fehlt/);
  // Dieselbe Regel wie im Server: eine Nummer, die Haben schon belegt, wird vor dem Anlegen abgelehnt, am Feld der Nummer
  await neu.getByLabel("Elternkategorie").selectOption("software");
  await neu.getByLabel("Kontonummer").fill("4964");
  await neu.getByLabel("Name", { exact: true }).fill("Software: Entwicklung");
  await anlegen.click();
  await expect(neu.getByLabel("Kontonummer")).toBeFocused();
  await expect(neu.getByLabel("Kontonummer")).toHaveAccessibleDescription(/in Haben schon belegt/);
  await neu.getByLabel("Kontonummer").fill("4999");
  await expect(neu).not.toContainText("in Haben schon belegt");
  await anlegen.click();
  await expect(page.getByText("Konto 4999 angelegt.")).toBeVisible();
  const liste = karte.getByRole("group", { name: "Eigene Konten der Firma" });
  await expect(liste).toContainText("4999");
  await expect(liste).toContainText("Software: Entwicklung");
  await ohneAxeVerstoesse(page, ["/einstellungen?bereich=konten"]);

  // Am Beleg: nur zur gewählten Kategorie, leer heißt das Konto der Kategorie
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "codewerk.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Codewerk GmbH") }]);
  await expect(page.getByText("codewerk.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /codewerk\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  await page.getByLabel("Lieferant", { exact: true }).fill("Codewerk GmbH");
  await page.getByLabel("Belegdatum").fill(day(-3));
  // Das Konto steht in der Auswahl der Kategorie unter seiner Elternkategorie und bringt sie mit
  const konto = "Software: Entwicklung (4999)";
  await kategorieFeld(page, 1).fill("Entwicklung");
  await expect(page.getByRole("option").filter({ hasText: konto })).toContainText(/Eigenes Konto zu Software/);
  // Eingerückt unter seiner Kategorie
  await expect(page.getByRole("option").filter({ hasText: konto })).toHaveCSS("padding-left", "28px");
  await waehleEigenesKonto(kategorieFeld(page, 1), konto);
  await nettoEintragen(page, "60,00");
  // Eine Kategorie gewählt: das Konto der Kategorie, das eigene fällt weg
  await waehleKategorie(kategorieFeld(page, 1), "software");
  await expect(kategorieFeld(page, 1)).toHaveValue(kategorieName("software"));
  await waehleEigenesKonto(kategorieFeld(page, 1), konto);

  // Je Position wählbar: Die neue übernimmt Kategorie und Konto der vorigen, eine andere Kategorie hat keins
  await positionHinzufuegen(page);
  await expect(kategorieFeld(page, 2)).toHaveValue(konto);
  await waehleKategorie(kategorieFeld(page, 2), "buero");
  await nettoEintragen(page, "40,00", 2);
  const gespeichert = page.waitForResponse((r) => r.url().includes("/_serverFn/") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Speichern" }).click();
  expect((await gespeichert).ok()).toBe(true);
  await page.reload();
  await warteAufHydrierung(page);
  await expect(kategorieFeld(page, 1)).toHaveValue(konto);
  await expect(kategorieFeld(page, 2)).toHaveValue(kategorieName("buero"));

  // Gebucht: die Buchung steht auf 4999. Mit dem Kürzel statt dem Knopf, auch aus einem Eingabefeld (#2453)
  await page.getByLabel("Lieferant", { exact: true }).focus();
  await page.keyboard.press("ControlOrMeta+Enter");
  await bestaetigen(page, "Buchen");
  await expect(page.getByText(/Gebucht .*festgeschrieben/)).toBeVisible();
  await go(`/konten/4999?jahr=${YEAR}`);
  await expect(page.getByText("Software: Entwicklung").first()).toBeVisible();

  // Archiviert: nicht mehr zur Wahl, der gebuchte Beleg behält es
  await go("/einstellungen?bereich=konten");
  await page.getByRole("button", { name: "Konto 4999 archivieren" }).click();
  await expect(page.getByText("Konto 4999 archiviert.")).toBeVisible();
  await expect(karte).toContainText("Archiviert");
  // Ein Konto mit Belegen lässt sich nicht löschen
  await page.getByRole("button", { name: "Konto 4999 löschen" }).click();
  await bestaetigen(page, "Löschen");
  await expect(page.getByText(/wird in Belegen verwendet/)).toBeVisible();
});

vorsteuerPruefen(() => page, DURCHLAUF);

test("Leistungszeitraum: zwei Felder am Beleg, gespeichert und wieder angezeigt (#693)", async ({ browser }) => {
  test.setTimeout(180_000);
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "zeitraum.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Funknetz Mobil GmbH") }]);
  await expect(page.getByText("zeitraum.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /zeitraum\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  // Das Formular kommt nach dem Laden aus einer Server-Function; ohne dieses Warten greift jeder
  // Zugriff auf die Felder ins Leere und der Test hielte den Stand für einen ohne Leistungszeitraum
  const belegdatum = page.getByLabel("Belegdatum");
  await belegdatum.waitFor({ state: "visible", timeout: 30_000 });

  await page.getByLabel("Lieferant", { exact: true }).fill("Funknetz Mobil GmbH");
  await page.getByLabel("Belegdatum").fill(day(-9));
  await waehleKategorie(page.getByLabel("Kategorie"), "telefon");
  await nettoEintragen(page, "38,57");
  // Der Leistungszeitraum steht in den Belegdaten, neben dem Belegdatum (#1975)
  await page.getByLabel("Leistung von").fill(day(-24));
  await page.getByLabel("Leistung bis").fill(day(-9));
  // Die Meldung ist Beiwerk; der Beweis ist, dass der Zeitraum nach dem Neuladen noch steht
  const speichern = serverAufrufe(page);
  await page.getByRole("button", { name: "Speichern" }).click();
  await speichern.fertig();

  await page.reload();
  await belegdatum.waitFor({ state: "visible", timeout: 30_000 });
  await expect(page.getByLabel("Leistung von")).toHaveValue(day(-24).split("-").reverse().join("."));
  await expect(page.getByLabel("Leistung bis")).toHaveValue(day(-9).split("-").reverse().join("."));
  // Darunter steht wie in der Rechnung, was gilt; bei einem Text, der kein Tag ist, die Regel statt des alten Tags (#355)
  const hinweis = page.locator("#leistung-hint");
  const tt = (iso: string) => iso.split("-").reverse().join(".");
  await expect(hinweis).toHaveText(`Leistungszeitraum ${tt(day(-24))} bis ${tt(day(-9))}.`);
  await page.getByLabel("Leistung von").fill("31.04.2026");
  await page.getByLabel("Leistung von").press("Tab");
  await expect(hinweis).toHaveText("Leer gilt das Belegdatum.");
});

/**
 * Letzter Tag des dritten Monatsabschnitts ab `von` (§ 188 Abs. 2 und 3 BGB, wie teilleistungsmonate in @haben/core):
 * Teilleistungen je Monat gehen nur mit ganzen Abschnitten.
 */
function dreiMonateAb(von: string): string {
  const [jahr, monat, tag] = von.split("-").map(Number) as [number, number, number];
  const ziel = monat + 2; // Monatsindex ab 0: drei Monate nach `von`
  const letzter = new Date(Date.UTC(jahr, ziel + 1, 0)).getUTCDate();
  return new Date(Date.UTC(jahr, ziel, tag > letzter ? letzter : tag - 1)).toISOString().slice(0, 10);
}

test("Teilleistungen je Monat: Häkchen nur bei § 13b mit EU-Leistung über mehrere Monate, gespeichert, nach dem Buchen gesperrt (#2182)", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "abo-monate.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Abo Cloud Ltd") }]);
  await expect(page.getByText("abo-monate.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /abo-monate\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  const belegdatum = page.getByLabel("Belegdatum");
  await belegdatum.waitFor({ state: "visible", timeout: 30_000 });

  await page.getByLabel("Lieferant", { exact: true }).fill("Abo Cloud Ltd");
  await belegdatum.fill(day(-9));
  await waehleKategorie(page.getByLabel("Kategorie"), "software");
  await nettoEintragen(page, "300,00");
  await weitereAngabenOeffnen(page);
  // Drei ganze Monatsabschnitte: auch ein Tag zu früh endet noch in mehreren Monaten (sonst fällt das Häkchen weg, wenn `von` auf den 2. fällt)
  const von = day(-110);
  const ende = dreiMonateAb(von);
  await page.getByLabel("Leistung von").fill(von);
  await page.getByLabel("Leistung bis").fill(ende);
  const haekchen = page.getByRole("checkbox", { name: /^Teilleistungen je Monat/ });
  // Ohne § 13b, beim Drittland und mit einem Zeitraum in nur einem Monat ändert es nichts und fehlt
  await expect(haekchen).toHaveCount(0);
  await umsatzsteuerWaehlen(page, "eu");
  await expect(haekchen).toBeVisible();
  await expect(haekchen).not.toBeChecked();
  await expect(haekchen).toHaveAccessibleDescription(/verteilt Netto und Steuer gleichmäßig/);
  await umsatzsteuerWaehlen(page, "drittland");
  await expect(haekchen).toHaveCount(0);
  await umsatzsteuerWaehlen(page, "eu");
  await page.getByLabel("Leistung von").fill(ende);
  await expect(haekchen).toHaveCount(0);
  await page.getByLabel("Leistung von").fill(von);
  await haekchen.check();
  await expect(page.locator("details:has(> summary > #steuer-und-waehrung) > summary")).toContainText("je Monat");

  // Ein Tag zu früh: Der Fehler steht unter der Beschriftung über dem Hinweis und wird zuerst vorgelesen, sobald der Fokus auf dem Kästchen liegt (#3158)
  await page.getByLabel("Leistung bis").fill(new Date(Date.parse(ende) - 86_400_000).toISOString().slice(0, 10));
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(haekchen).toBeFocused();
  await expect(haekchen).toHaveAccessibleDescription(
    /^Teilleistungen je Monat brauchen ganze Monate ab „Leistung von“: „Leistung bis“ am .+\. Für eine Leistung mit einem Preis je Monat/,
  );
  const zeile = page.locator(".checkbox-hinted", { has: haekchen });
  expect((await zeile.locator(".field-error").boundingBox())!.y).toBeLessThan((await zeile.locator(".field-hint").boundingBox())!.y);
  // Stimmt der Zeitraum wieder, nennt die Beschreibung nur den Hinweis
  await page.getByLabel("Leistung bis").fill(ende);
  await expect(haekchen).toHaveAccessibleDescription(/^Für eine Leistung mit einem Preis je Monat.+in dem die Leistung endet\.$/);

  const speichern = serverAufrufe(page);
  await page.getByRole("button", { name: "Speichern" }).click();
  await speichern.fertig();
  await page.reload();
  await belegdatum.waitFor({ state: "visible", timeout: 30_000 });
  // Erst nach dem Laden aufklappen: Ein Klick vor der Hydrierung klappt auf, und React klappt wieder zu
  await warteAufHydrierung(page);
  await expect(page.locator("details:has(> summary > #steuer-und-waehrung) > summary")).toContainText("je Monat");
  await weitereAngabenOeffnen(page);
  await expect(haekchen).toBeChecked();

  await page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true }).click();
  await bestaetigen(page, "Buchen");
  await expect(page.getByText(/Gebucht .*festgeschrieben/)).toBeVisible();
  await weitereAngabenOeffnen(page);
  await expect(haekchen).toBeChecked();
  await expect(haekchen).toBeDisabled();
});

test("Buchen in eine abgegebene Voranmeldung: Haben fragt vorher, Abbrechen bucht nicht, danach führt ein Link zum Zeitraum (#4413)", async ({ browser }) => {
  // Als in ELSTER abgegeben vermerkt, ohne den Beleg. Ein Monat vor allen Belegen dieses Abschnitts
  const [jahr, monat] = [YEAR - 1, 10];
  const zeitraum = `${jahr}-${monat}`;
  const sql = testClient(databaseUrlFuer(DURCHLAUF), { max: 1 });
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', 'e2e-test', true)`;
      await tx`insert into vat_returns (year, month, status, source, sent_at, locked_at) values (${jahr}, ${monat}, 'sent', 'manuell', now(), now())`;
    });
  } finally {
    await sql.end();
  }

  await go("/belege");
  await page
    .locator("input[type=file][multiple]")
    .setInputFiles([{ name: "nachzuegler.jpg", mimeType: "image/jpeg", buffer: await receiptJpeg(browser, "Papierhaus Nord") }]);
  await expect(page.getByText("nachzuegler.jpg: abgelegt.")).toBeVisible();
  await page
    .getByRole("link", { name: /nachzuegler\.jpg/ })
    .first()
    .click();
  await page.waitForURL(/belege\/[0-9a-f-]{36}$/);
  await page.locator("#beleg-form").waitFor();
  await page.getByLabel("Lieferant", { exact: true }).fill("Papierhaus Nord");
  await page.getByLabel("Belegdatum").fill(`${zeitraum}-14`);
  await waehleKategorie(kategorieFeld(page, 1), "buero");
  await nettoEintragen(page, "100,00");

  const buchen = page.locator(".page-head").getByRole("button", { name: "Buchen", exact: true });
  const frage = page.getByRole("dialog", { name: `Trotz abgegebener Voranmeldung Oktober ${jahr} buchen?` });
  await buchen.click();
  await bestaetigen(page, "Buchen");
  await expect(frage).toContainText("+19,00 € Vorsteuer");
  await expect(frage).toContainText("Kam die Rechnung erst nach dem Zeitraum an? Dann war die Voranmeldung richtig");
  await expect(frage).toContainText("Lag die Rechnung schon vor? Dann kannst du die Voranmeldung berichtigen");
  expect(await axeVerstoesse(page)).toEqual([]);

  // Abbrechen bucht nicht und zeigt keinen Fehler
  await frage.getByRole("button", { name: "Abbrechen" }).click();
  await expect(frage).toHaveCount(0);
  await expect(buchen).toBeEnabled();
  await expect(page.getByText(/Gebucht .*festgeschrieben/)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);

  await buchen.click();
  await bestaetigen(page, "Buchen");
  await frage.getByRole("button", { name: "Trotzdem buchen" }).click();
  await expect(page.getByText(/Gebucht .*festgeschrieben/)).toBeVisible();
  const hinweis = page.getByRole("status").filter({ hasText: "Damit weicht Haben von der abgegebenen Voranmeldung" });
  await hinweis.getByRole("link", { name: `Voranmeldung Oktober ${jahr}` }).click();
  await page.waitForURL(new RegExp(`/umsatzsteuer/${zeitraum}$`));
  await expect(page.getByRole("button", { name: "Berichtigte Anmeldung anlegen" })).toBeVisible();
  await hinweis.getByRole("button", { name: "Hinweis schließen" }).click();
  await expect(hinweis).toHaveCount(0);
});

test("Seiten mit den Daten dieses Abschnitts ohne axe-Verstöße", async () => {
  await ohneAxeVerstoesse(page, ["/belege"]);
});

test("Keine Fehler im Browser", async () => {
  expect(pageErrors).toEqual([]);
});
