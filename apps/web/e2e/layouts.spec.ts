import { vorschauBilderMerken, vorschauSvg } from "./vorschau-svg.ts";
import { readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { unzipSync } from "fflate";
import { TESTSCHRIFT_FAMILIE, testschrift } from "@haben/dokumente/testschrift";
import { paketArchiv } from "../src/server/modules/stammdaten/test-paket.ts";
import { SESSION } from "./daten.ts";
import { LAYOUT_PAKETE_PORT } from "./durchlaeufe.ts";
import { aktionenEinzeln, aufrufScheitert, neueDatenSpaeter } from "./gestaltung.ts";
import { bilder, fokusAuf, gehe, warteAufHydrierung, weiterIn } from "./warten.ts";

/*
 * Eigene Belegvorlagen (#113): hochladen mit Prüfung, Rückfrage bei Paketen, zuordnen, in der Vorschau sehen, löschen.
 * Nutzt das Angebot, damit Tests der Rechnungsvorschau in anderen Dateien nicht das eigene Layout sehen.
 */

test.describe.configure({ mode: "serial" });

/** Paketquelle wie Typst Universe: marke 0.1.0 braucht hilfe 1.0.0 */
const ARCHIVE: Record<string, Buffer> = {
  "/marke-0.1.0.tar.gz": paketArchiv("marke", "0.1.0", '#import "@preview/hilfe:1.0.0": gruss\n#let marke() = text(8pt)[AUS DEM PAKET #gruss]'),
  "/hilfe-1.0.0.tar.gz": paketArchiv("hilfe", "1.0.0", '#let gruss = "HALLO"'),
};
let paketquelle: Server;
test.beforeAll(async () => {
  paketquelle = createServer((request, response) => {
    const archiv = ARCHIVE[new URL(request.url ?? "/", "http://localhost").pathname];
    response.writeHead(archiv ? 200 : 404, { "content-type": "application/gzip" });
    response.end(archiv ?? "");
  });
  await new Promise<void>((resolve) => paketquelle.listen(LAYOUT_PAKETE_PORT, "127.0.0.1", resolve));
});
test.afterAll(() => new Promise<void>((resolve) => paketquelle.close(() => resolve())));

async function einstellungen(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 }, storageState: SESSION })).newPage();
  await vorschauBilderMerken(page);
  await gehe(page, "/einstellungen?bereich=gestaltung");
  return page;
}

const karte = (p: Page) => p.getByRole("region", { name: "Layouts", exact: true });
/** Auswahl einer Belegart; die Tabelle steht eingeklappt, solange alle dasselbe Layout haben */
async function layoutFuer(p: Page, art: string) {
  const jeBeleg = karte(p).locator("details.layouts-je-beleg");
  if (!(await jeBeleg.evaluate((element: HTMLDetailsElement) => element.open))) await jeBeleg.locator("summary").click();
  return karte(p).getByLabel(`Layout für ${art}`);
}
const hochladen = (p: Page) => karte(p).getByRole("form", { name: "Layout hochladen" });
/** Meldung nach dem Hochladen; der Hinweis „Keine Gewähr“ steht immer darüber */
const meldung = (p: Page) => hochladen(p).locator(".banner:not(.banner-warn)");
/** Meldung nach dem Speichern; die Muster, die noch gesetzt werden, sind auch Statusbereiche */
const gespeichert = (p: Page) => karte(p).getByRole("status").filter({ hasText: "Gespeichert" }).first();
/** Die Kachel eines Layouts im Muster, am Namen erkannt */
const kachel = (p: Page, name: string) => karte(p).locator(".layout-kachel").filter({ hasText: name });

async function datei(page: Page, name: string, inhalt: string) {
  await hochladen(page).getByLabel("Name").fill(name);
  await hochladen(page)
    .getByLabel("Typst-Datei")
    .setInputFiles({ name: `${name}.typ`, mimeType: "text/plain", buffer: Buffer.from(inhalt) });
  await hochladen(page).getByRole("button", { name: "Prüfen und speichern" }).click();
}

/** Die Liste der eigenen Layouts samt ihrer Meldung */
const eigene = (p: Page) => karte(p).getByRole("region", { name: "Eigene Layouts" });

/** Ihre Meldung nach einer Aktion; solange Haben ein Layout setzt, steht daneben noch ein Statusbereich */
const erledigt = (p: Page, text: string) => karte(p).getByRole("status").filter({ hasText: text });

/** Mit der Tastatur über einen `UploadButton`: Nur so hat der Knopf vor dem Hochladen den Fokus */
async function dateiWaehlen(page: Page, knopf: Locator, inhalt: string) {
  const [auswahl] = await Promise.all([page.waitForEvent("filechooser"), knopf.press("Enter")]);
  await auswahl.setFiles({ name: "layout.typ", mimeType: "text/plain", buffer: Buffer.from(inhalt) });
}

/** Löscht ein eigenes Layout mit der Tastatur; `loeschen` wartet auch, bis es weg ist */
async function loeschenDruecken(page: Page, name: string) {
  await eigene(page)
    .getByRole("button", { name: `${name} löschen`, exact: true })
    .press("Enter");
  await page
    .getByRole("dialog", { name: `Layout „${name}“ löschen?` })
    .getByRole("button", { name: "Layout löschen" })
    .press("Enter");
}
async function loeschen(page: Page, name: string) {
  await loeschenDruecken(page, name);
  await expect(karte(page).getByRole("button", { name: `${name} löschen`, exact: true })).toHaveCount(0);
}

const OHNE_PFLICHTANGABEN = "#let d = json(bytes(sys.inputs.data))\n= #d.title";
const startvorlage = async (page: Page) => (await page.request.get("/api/belegvorlagen?datei=start&art=beleg")).text();
const ROT = `#place(top + left, dx: 5mm, dy: 5mm, text(14pt, fill: rgb("#d40000"))[EIGENES LAYOUT])`;

// Hier statt in gestaltung-*.spec.ts: Die Tests dieser Datei ändern die Zuordnung und liefen dort parallel daneben
test("Die Einstellungen nennen je Belegart das eingebaute Layout", async ({ browser }) => {
  const page = await einstellungen(browser);
  // Die Kachel, die gilt, trägt „Aktuell“; die Tabelle je Belegart steht eingeklappt, solange alle dasselbe haben
  await expect(karte(page).locator(".layout-kachel:has(.layout-kachel-aktuell)")).toContainText("Klar");
  await expect(karte(page).locator(".layout-kachel-aktuell")).toHaveText("Aktuell: alle Belegarten");
  await karte(page).getByText("Je Belegart abweichend wählen").click();
  await expect(karte(page).getByRole("row")).toHaveCount(6);
  // Ohne eigene Zuordnung steht je Belegart das eingebaute Layout in der Auswahl
  const mahnung = karte(page).getByLabel("Layout für Mahnung");
  await expect(mahnung).toHaveValue("eingebaut:klar");
  await expect(mahnung.locator("option:checked")).toHaveText("Klar (eingebaut)");
  await page.context().close();
});

test("Jedes Layout zeigt sein Muster; ein Klick vergrößert es, Escape schließt", async ({ browser }) => {
  const page = await einstellungen(browser);
  await expect(karte(page).locator(".layout-kachel").filter({ hasText: "Eingebaut" })).toHaveCount(5);
  await expect(karte(page).locator(".layout-kachel-seite img")).toHaveCount(5, { timeout: 60_000 });
  await karte(page).getByRole("button", { name: "Muster Atelier vergrößern" }).click();
  const dialog = page.getByRole("dialog", { name: "Atelier" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("img")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.context().close();
});

/** Hält die Server-Funktionen an, bis die zurückgegebene Funktion aufgerufen wird: So lange prüft Haben das Layout */
async function serverAnhalten(page: Page): Promise<() => void> {
  let weiter = () => {};
  const warten = new Promise<void>((resolve) => (weiter = resolve));
  await page.route("**/_serverFn/**", async (route) => {
    await warten;
    await route.continue();
  });
  return weiter;
}

test("Ein Layout ohne Pflichtangaben wird abgelehnt und nicht gespeichert", async ({ browser }) => {
  const page = await einstellungen(browser);
  await expect(hochladen(page).locator(".banner-warn")).toContainText("keine Gewähr");
  await datei(page, "Nur Titel", OHNE_PFLICHTANGABEN);
  // Ohne die Pflichtfelder lehnt Haben schon vor dem Setzen ab
  await expect(meldung(page)).toContainText("verwendet diese Pflichtfelder nicht");
  await expect(karte(page).getByText("Nur Titel", { exact: true })).toHaveCount(0);
  await page.context().close();
});

test("Bei Paketen fragt Haben erst nach, mit Abhängigkeiten; Abbrechen speichert nichts, Bestätigen schon", async ({ browser }) => {
  const page = await einstellungen(browser);
  const quelltext = `#import "@preview/marke:0.1.0": marke\n${await startvorlage(page)}\n#marke()\n`;
  await datei(page, "Mit Paket", quelltext);
  const frage = page.getByRole("dialog", { name: "Pakete aus dem Netz laden?" });
  await expect(frage).toContainText("@preview/marke:0.1.0");
  await expect(frage).toContainText("@preview/hilfe:1.0.0");
  const abbrechen = async () => {
    await expect(frage.getByRole("button", { name: "Abbrechen" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(frage).toHaveCount(0);
  };
  await abbrechen();
  // Der Fokus steht wieder dort, wo abgeschickt wurde, nicht am Seitenanfang: auf dem Knopf, nach Enter im Feld
  const pruefen = hochladen(page).getByRole("button", { name: "Prüfen und speichern" });
  await expect(pruefen).toBeFocused();
  await expect(karte(page).getByText("Mit Paket", { exact: true })).toHaveCount(0);
  // Es gibt nichts mehr zu bestätigen, also bleibt auch keine Aufforderung dazu stehen (#4225)
  await expect(meldung(page)).toHaveCount(0);
  await hochladen(page).getByLabel("Name").press("Enter");
  await abbrechen();
  await expect(hochladen(page).getByLabel("Name")).toBeFocused();
  // Safari gibt den Fokus beim Klick auf einen Knopf nicht ihm, sondern <main>
  await page.locator("main").focus();
  await pruefen.dispatchEvent("click");
  await abbrechen();
  await expect(pruefen).toBeFocused();

  await datei(page, "Mit Paket", quelltext);
  await frage.getByRole("button", { name: "Pakete laden und prüfen" }).click();
  await expect(meldung(page)).toContainText("Geprüft und gespeichert");
  await expect(pruefen).toBeFocused();
  const zeile = karte(page).getByRole("listitem").filter({ hasText: "Mit Paket" });

  // Ersetzen fragt bei geänderter Vorlage erneut; nach dem Abbruch steht der Fokus auf dem Knopf der Zeile
  const ersetzen = zeile.getByRole("button", { name: "Mit Paket ersetzen" });
  await dateiWaehlen(page, ersetzen, `${quelltext}\n// geändert\n`);
  await abbrechen();
  await expect(ersetzen).toBeFocused();
  await expect(eigene(page).getByRole("alert")).toHaveCount(0);

  // Fehlen die Pakete nach einer Wiederherstellung, verschwindet der Knopf mit dem Hinweis, sobald sie wieder da sind (#4225)
  const id = new URL((await zeile.getByRole("link").getAttribute("href"))!, page.url()).searchParams.get("id")!;
  await rm(`${process.env.E2E_DOCUMENTS_DIR ?? "test-results/e2e-belege"}/vorlagen/${id}/pakete`, { recursive: true });
  await gehe(page, "/einstellungen?bereich=gestaltung");
  const ladenWeiter = await serverAnhalten(page);
  await zeile.getByRole("button", { name: "Pakete neu laden für Mit Paket" }).press("Enter");
  await expect(eigene(page).getByText("Haben setzt das Layout")).toBeVisible();
  ladenWeiter();
  await fokusAuf(page, erledigt(page, "Pakete geladen und geprüft."));
  await zeile.getByRole("button", { name: "Löschen" }).click();
  await page
    .getByRole("dialog", { name: /Layout „Mit Paket“ löschen\?/ })
    .getByRole("button", { name: "Layout löschen" })
    .click();
  await expect(karte(page).getByText("Mit Paket", { exact: true })).toHaveCount(0);
  await page.context().close();
});

test("Kommt die Rückfrage zu Paketen erst, wenn man schon woanders ist, geht der Fokus nach „Abbrechen“ dorthin zurück", async ({ browser }) => {
  const page = await einstellungen(browser);
  const vorlage = await startvorlage(page);
  await datei(page, "Schlicht", vorlage);
  await expect(meldung(page)).toContainText("Geprüft und gespeichert");
  const zeile = karte(page).getByRole("listitem").filter({ hasText: "Schlicht" });
  const frage = page.getByRole("dialog", { name: "Pakete aus dem Netz laden?" });
  const nachfragen = async (weiter: () => void) => {
    weiter();
    await expect(frage.getByRole("button", { name: "Abbrechen" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(frage).toHaveCount(0);
  };

  // In eine andere Rückfrage, die schon offen steht: Alles dahinter nimmt den Fokus nicht an
  let weiter = await serverAnhalten(page);
  await datei(page, "Mit Paket", `#import "@preview/marke:0.1.0": marke\n${vorlage}\n#marke()\n`);
  await zeile.getByRole("button", { name: "Löschen" }).click();
  const loeschen = page.getByRole("dialog", { name: "Layout „Schlicht“ löschen?" });
  await nachfragen(weiter);
  await expect(loeschen.getByRole("button", { name: "Abbrechen" })).toBeFocused();
  await page.keyboard.press("Enter");

  // In ein Feld, in dem man inzwischen schreibt
  weiter = await serverAnhalten(page);
  await hochladen(page).getByRole("button", { name: "Prüfen und speichern" }).click();
  await zeile.getByRole("button", { name: "Umbenennen" }).click();
  const neuerName = karte(page).getByLabel("Neuer Name für Schlicht");
  await neuerName.fill("Schli");
  await nachfragen(weiter);
  await expect(neuerName).toBeFocused();

  await karte(page).locator(".own-layout-rename").getByRole("button", { name: "Abbrechen" }).click();
  await zeile.getByRole("button", { name: "Löschen" }).click();
  await loeschen.getByRole("button", { name: "Layout löschen" }).click();
  await expect(zeile).toHaveCount(0);
  await page.context().close();
});

test("Schließt die Rückfrage zu Paketen das Flyout mit dem Fokus, geht er nach „Abbrechen“ auf „Prüfen und speichern“", async ({ browser }) => {
  const page = await einstellungen(browser);
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  await nav.getByRole("button", { name: "Seitenleiste einklappen" }).click();
  const vorlage = await startvorlage(page);
  const weiter = await serverAnhalten(page);
  await datei(page, "Mit Paket", `#import "@preview/marke:0.1.0": marke\n${vorlage}\n#marke()\n`);

  // Per Tastatur in die eingeklappte Navigation: Der Fokus steht auf dem ersten Link des Flyouts
  await nav.locator(".nav-rail-trigger").first().press("Enter");
  const flyout = nav.locator(".nav-flyout:not([hidden])");
  await expect(flyout.locator("a").first()).toBeFocused();

  weiter();
  const frage = page.getByRole("dialog", { name: "Pakete aus dem Netz laden?" });
  await expect(frage.getByRole("button", { name: "Abbrechen" })).toBeFocused();
  // Der Fokus liegt jetzt außerhalb des Flyouts, es schließt sich, der Link nimmt ihn nicht mehr an
  await expect(flyout).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(frage).toHaveCount(0);
  await expect(hochladen(page).getByRole("button", { name: "Prüfen und speichern" })).toBeFocused();
  await page.context().close();
});

test("Hochladen und Ersetzen ohne Pakete: Der Fokus bleibt auf dem Knopf, bei Fehler und Erfolg (#4225)", async ({ browser }) => {
  const page = await einstellungen(browser);
  const vorlage = await startvorlage(page);
  const pruefen = hochladen(page).getByRole("button", { name: "Prüfen und speichern" });
  await datei(page, "Hausstil", OHNE_PFLICHTANGABEN);
  await expect(meldung(page)).toContainText("verwendet diese Pflichtfelder nicht");
  await fokusAuf(page, pruefen);
  await datei(page, "Hausstil", vorlage);
  await expect(meldung(page)).toContainText("Geprüft und gespeichert");
  await fokusAuf(page, pruefen);

  // Der Knopf klebt weder am Feld darüber noch an der Meldung darunter. In einem Schritt gemessen: Die Seite kann noch rollen
  const abstand = await hochladen(page).evaluate((form) => {
    const lage = (was: string) => form.querySelector(was)!.getBoundingClientRect();
    const knopf = lage("button[type=submit]");
    return { oben: knopf.top - lage(".form-grid").bottom, unten: lage(".banner:not(.banner-warn)").top - knopf.bottom };
  });
  expect(abstand.oben).toBeGreaterThanOrEqual(12);
  expect(abstand.unten).toBeGreaterThanOrEqual(12);

  const ersetzen = eigene(page).getByRole("button", { name: "Hausstil ersetzen" });
  await dateiWaehlen(page, ersetzen, OHNE_PFLICHTANGABEN);
  await expect(eigene(page).getByRole("alert")).toContainText("verwendet diese Pflichtfelder nicht");
  await fokusAuf(page, ersetzen);
  await dateiWaehlen(page, ersetzen, `${vorlage}\n// geändert\n`);
  await expect(erledigt(page, "„Hausstil“ geprüft und ersetzt.")).toBeVisible();
  await fokusAuf(page, ersetzen);
  // Die Meldung kann einen Hinweis tragen, etwa auf eine fehlende Schrift: „Umbenennen“ abzubrechen nimmt sie nicht weg
  await eigene(page).getByRole("button", { name: "Hausstil umbenennen", exact: true }).press("Enter");
  await eigene(page).getByRole("button", { name: "Abbrechen" }).press("Enter");
  await bilder(page);
  await expect(erledigt(page, "„Hausstil“ geprüft und ersetzt.")).toBeVisible();
  await loeschen(page, "Hausstil");
  await page.context().close();
});

test("Umbenennen führt ins Feld und zurück auf den Knopf, Löschen auf die Meldung; jeder Knopf nennt sein Layout (#4225)", async ({ browser }) => {
  const page = await einstellungen(browser);
  for (const name of ["Hausstil", "Beistil"]) {
    await datei(page, name, await startvorlage(page));
    await expect(eigene(page).getByRole("link", { name: `${name} herunterladen`, exact: true })).toBeVisible();
  }
  const umbenennen = eigene(page).getByRole("button", { name: "Hausstil umbenennen", exact: true });
  const feld = eigene(page).getByLabel("Neuer Name für Hausstil");
  await umbenennen.press("Enter");
  await fokusAuf(page, feld);
  // Ein zweites Mal gedrückt, während das Feld schon offen ist
  await umbenennen.press("Enter");
  await fokusAuf(page, feld);
  await eigene(page).getByRole("button", { name: "Abbrechen" }).press("Enter");
  await expect(feld).toHaveCount(0);
  await fokusAuf(page, umbenennen);

  // Lehnt Haben den Namen ab, bleibt das Feld offen; nach „Abbrechen“ ist auch die Meldung weg
  await umbenennen.press("Enter");
  await feld.fill("Beistil");
  await page.keyboard.press("Enter");
  await expect(eigene(page).getByRole("alert")).toContainText("Es gibt schon ein Layout");
  await fokusAuf(page, feld);
  await eigene(page).getByRole("button", { name: "Abbrechen" }).press("Enter");
  await expect(eigene(page).getByRole("alert")).toHaveCount(0);
  await fokusAuf(page, umbenennen);

  // Esc bricht ab wie „Abbrechen“ (#4246)
  await umbenennen.press("Enter");
  await feld.fill("Beistil");
  await page.keyboard.press("Enter");
  await expect(eigene(page).getByRole("alert")).toContainText("Es gibt schon ein Layout");
  await feld.press("Escape");
  await expect(feld).toHaveCount(0);
  await expect(eigene(page).getByRole("alert")).toHaveCount(0);
  await fokusAuf(page, umbenennen);

  await umbenennen.press("Enter");
  await feld.fill("Zweitstil");
  await eigene(page).getByRole("button", { name: "Speichern" }).press("Enter");
  await expect(erledigt(page, "Umbenannt.")).toBeVisible();
  await fokusAuf(page, eigene(page).getByRole("button", { name: "Zweitstil umbenennen", exact: true }));

  // Die Liste ist nach Namen sortiert: Rückt die Zeile dabei nach oben, hängt React sie im DOM um (#4225)
  const zeilen = eigene(page).getByRole("listitem");
  await eigene(page).getByRole("button", { name: "Zweitstil umbenennen", exact: true }).press("Enter");
  await eigene(page).getByLabel("Neuer Name für Zweitstil").fill("Angebotsstil");
  await page.keyboard.press("Enter");
  await expect(zeilen.first()).toContainText("Angebotsstil");
  await fokusAuf(page, eigene(page).getByRole("button", { name: "Angebotsstil umbenennen", exact: true }));

  // Wer während des Speicherns schon das nächste umbenennt, bleibt dort, auch wenn die Zeilen den Platz tauschen
  await eigene(page).getByRole("button", { name: "Angebotsstil umbenennen", exact: true }).press("Enter");
  const weiter = await serverAnhalten(page);
  await eigene(page).getByLabel("Neuer Name für Angebotsstil").fill("Hausstil");
  await page.keyboard.press("Enter");
  await eigene(page).getByRole("button", { name: "Beistil umbenennen", exact: true }).press("Enter");
  const naechstes = eigene(page).getByLabel("Neuer Name für Beistil");
  await naechstes.fill("Beist");
  // Zwei Aktionen zugleich nähmen sich Meldung und Fokus gegenseitig weg
  await expect(eigene(page).getByRole("button", { name: "Beistil löschen", exact: true })).toBeDisabled();
  weiter();
  await expect(zeilen.last()).toContainText("Hausstil");
  await fokusAuf(page, naechstes);
  await page.keyboard.type("il 2");
  await expect(naechstes).toHaveValue("Beistil 2");

  // Beim Löschen ebenso: Die Meldung holt den Fokus nur, wenn er sonst verloren wäre
  const loeschenWeiter = await serverAnhalten(page);
  await loeschenDruecken(page, "Hausstil");
  await weiterIn(page, naechstes);
  // Beim Löschen setzt Haben nichts (#4246)
  await expect(eigene(page).getByRole("button", { name: "Hausstil löschen", exact: true })).toBeDisabled();
  await expect(eigene(page).getByText("Haben setzt das Layout")).toHaveCount(0);
  loeschenWeiter();
  await expect(erledigt(page, "Layout „Hausstil“ gelöscht. Wo es zugeordnet war")).toBeVisible();
  await fokusAuf(page, naechstes);

  // Klappt das Löschen nicht, bleibt der Knopf und mit ihm der Fokus
  await aufrufScheitert(page);
  await loeschenDruecken(page, "Beistil");
  await expect(eigene(page).getByRole("alert")).toBeVisible();
  await fokusAuf(page, eigene(page).getByRole("button", { name: "Beistil löschen", exact: true }));

  // Mit dem letzten Layout ist auch die Liste weg, die Meldung bleibt
  await loeschen(page, "Beistil");
  await fokusAuf(page, erledigt(page, "Layout „Beistil“ gelöscht. Wo es zugeordnet war"));
  await expect(karte(page).getByText("Noch keine eigenen Layouts.")).toBeVisible();
  await page.context().close();
});

test("Umbenennen: Ein mit Esc verlassenes Speichern schließt das neu geöffnete Feld nicht (#4246)", async ({ browser }) => {
  const page = await einstellungen(browser);
  await datei(page, "Hausstil", await startvorlage(page));
  const umbenennen = eigene(page).getByRole("button", { name: /^(Hausstil|Zweitstil) umbenennen$/ });
  const feld = eigene(page).getByLabel(/^Neuer Name für/);
  await umbenennen.press("Enter");
  await feld.fill("Zweitstil");
  const weiter = await serverAnhalten(page);
  await page.keyboard.press("Enter");
  await expect(eigene(page).getByRole("button", { name: "Speichern" })).toBeDisabled();
  await feld.press("Escape");
  await fokusAuf(page, umbenennen);
  await umbenennen.press("Enter");
  await feld.fill("Drittstil");
  weiter();
  await expect(eigene(page).getByRole("button", { name: "Zweitstil löschen", exact: true })).toBeEnabled();
  await bilder(page);
  await expect(feld).toHaveValue("Drittstil");
  await fokusAuf(page, feld);
  await feld.press("Escape");
  await loeschen(page, "Zweitstil");
  await expect(karte(page).getByText("Noch keine eigenen Layouts.")).toBeVisible();
  await page.context().close();
});

test("Lange Liste: Der Knopf mit dem Fokus und die Meldung nach dem Ersetzen bleiben im Bild (#4225)", async ({ browser }) => {
  const page = await einstellungen(browser);
  const vorlage = await startvorlage(page);
  const namen = ["L1", "L2", "L3", "L4", "L5", "L6", "L7"];
  for (const name of namen) {
    await datei(page, name, vorlage);
    await expect(eigene(page).getByRole("link", { name: `${name} herunterladen`, exact: true })).toBeVisible();
  }
  const umbenennen = async (alt: string, neu: string) => {
    await eigene(page)
      .getByRole("button", { name: `${alt} umbenennen`, exact: true })
      .press("Enter");
    await eigene(page).getByLabel(`Neuer Name für ${alt}`).fill(neu);
    await page.keyboard.press("Enter");
    const knopf = eigene(page).getByRole("button", { name: `${neu} umbenennen`, exact: true });
    await fokusAuf(page, knopf);
    await expect(knopf).toBeInViewport({ ratio: 1 });
  };
  // Der Rand der Liste schneidet den Fokusrahmen nicht ab: 2 px Abstand und 2 px Linie (#4246)
  const luft = (knopf: Locator) =>
    knopf.evaluate((element) => {
      const liste = element.closest("ul")!;
      const [innen, rand] = [element.getBoundingClientRect(), liste.getBoundingClientRect()];
      return Math.min(innen.left - rand.left, rand.left + liste.clientWidth - innen.right);
    });
  expect(await luft(eigene(page).getByRole("button", { name: "L1 löschen", exact: true }))).toBeGreaterThanOrEqual(4);
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await luft(eigene(page).getByRole("link", { name: "L1 herunterladen", exact: true }))).toBeGreaterThanOrEqual(4);
  await page.setViewportSize({ width: 1400, height: 1000 });

  // Ab sieben rollt die Liste: Die Zeile wandert ans Ende und wieder an den Anfang
  await umbenennen("L1", "L9");
  await umbenennen("L9", "L0");

  // Quer am Handy passen Zeile und Meldung nicht zugleich ins Bild
  await page.setViewportSize({ width: 844, height: 390 });
  await umbenennen("L0", "L1");
  const ersetzenWeiter = await serverAnhalten(page);
  await dateiWaehlen(page, eigene(page).getByRole("button", { name: "L1 ersetzen" }), `${vorlage}\n// geändert\n`);
  await expect(eigene(page).getByText("Haben setzt das Layout")).toBeVisible();
  ersetzenWeiter();
  await expect(erledigt(page, "„L1“ geprüft und ersetzt.")).toBeVisible();
  await bilder(page);
  await expect(erledigt(page, "„L1“ geprüft und ersetzt.")).toBeInViewport({ ratio: 1 });
  for (const name of namen) await loeschen(page, name);
  await page.context().close();
});

test("Ein langer Name ohne Leerzeichen macht die Seite nicht breiter als das Fenster (#4246)", async ({ browser }) => {
  const page = await einstellungen(browser);
  const lang = "Rechnungslayoutmitsehrlangemnamenohneleerzeichenundohneende1";
  await datei(page, lang, await startvorlage(page));
  await expect(kachel(page, lang)).toBeVisible();
  await expect(eigene(page).getByText(lang, { exact: true })).toBeVisible();
  // Auch in der Auswahl je Belegart und in der Rückfrage steht der ganze Name
  await layoutFuer(page, "Angebot");
  await eigene(page)
    .getByRole("button", { name: `${lang} löschen` })
    .press("Enter");
  for (const width of [1400, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await bilder(page);
    for (const selektor of ["html", "dialog.confirm-dialog"]) {
      const zuBreit = await page.locator(selektor).evaluate((element) => element.scrollWidth - element.clientWidth);
      expect(zuBreit, `${selektor} bei ${width} px`).toBeLessThanOrEqual(0);
    }
  }
  await page.getByRole("dialog").getByRole("button", { name: "Layout löschen" }).press("Enter");
  await expect(kachel(page, lang)).toHaveCount(0);
  await page.context().close();
});

test("Muster und Auswahl je Belegart: Nach jeder Aktion bleibt der Fokus (#4246)", async ({ browser }) => {
  const page = await einstellungen(browser);
  const verwenden = (name: string) => kachel(page, name).getByRole("button", { name: "Verwenden" });
  const uebernehmen = karte(page).getByRole("button", { name: "Übernehmen" });
  const verworfen = karte(page).getByRole("status").filter({ hasText: "Verworfen." });
  try {
    // „Verwerfen“ und „Übernehmen“ verschwinden mit der Aktion, der Fokus geht auf die Meldung
    await verwenden("Atelier").press("Enter");
    await karte(page).getByRole("button", { name: "Verwerfen" }).press("Enter");
    await fokusAuf(page, verworfen);
    await verwenden("Atelier").press("Enter");
    await expect(verworfen).toHaveCount(0);
    await aufrufScheitert(page);
    await uebernehmen.press("Enter");
    await expect(karte(page).getByRole("alert")).toBeVisible();
    await fokusAuf(page, uebernehmen);
    await uebernehmen.press("Enter");
    await fokusAuf(page, gespeichert(page));

    const auswahl = await layoutFuer(page, "Angebot");
    await neueDatenSpaeter(page);
    await auswahl.focus();
    await auswahl.selectOption({ label: "Modern (eingebaut)" });
    await expect(karte(page).locator("details.layouts-je-beleg").getByRole("status")).toContainText("Gespeichert");
    // Schon mit der Meldung, nicht erst mit den neuen Daten
    expect(await auswahl.locator("option:checked").textContent()).toBe("Modern (eingebaut)");
    await fokusAuf(page, auswahl);

    // Wer während des Speicherns woanders weiterarbeitet, bleibt dort
    await verwenden("Klar").press("Enter");
    const weiter = await serverAnhalten(page);
    await uebernehmen.press("Enter");
    await expect(uebernehmen).toBeDisabled();
    const name = hochladen(page).getByLabel("Name");
    await weiterIn(page, name);
    weiter();
    await expect(uebernehmen).toHaveCount(0);
    await fokusAuf(page, name);
  } finally {
    await gehe(page, "/einstellungen?bereich=gestaltung");
    const aktuell = kachel(page, "Klar").locator(".layout-kachel-aktuell");
    if ((await aktuell.count()) === 0 || (await aktuell.textContent()) !== "Aktuell: alle Belegarten") {
      await verwenden("Klar").click();
      await uebernehmen.click();
    }
    await expect(aktuell).toHaveText("Aktuell: alle Belegarten");
  }
  await page.context().close();
});

test("Muster: „Gespeichert, außer für …“ kommt ins Bild, auch wenn man schon woanders ist (#4246)", async ({ browser }) => {
  const page = await einstellungen(browser);
  await page.setViewportSize({ width: 1280, height: 640 });
  await datei(page, "Hausstil", await startvorlage(page));
  await expect(eigene(page).getByText("Hausstil", { exact: true })).toBeVisible();
  await kachel(page, "Hausstil").getByRole("button", { name: "Verwenden" }).press("Enter");
  const naechste = await aktionenEinzeln(page);
  await karte(page).getByRole("button", { name: "Übernehmen" }).press("Enter");
  const zuordnen = await naechste();
  const hex = page.getByRole("form", { name: "Akzentfarbe" }).getByLabel("Hex-Wert");
  await weiterIn(page, hex);
  await zuordnen.continue();
  await (await naechste()).continue();
  await expect(karte(page).getByRole("status").filter({ hasText: "Gespeichert, außer für Mahnung" })).toBeInViewport({ ratio: 1 });
  await expect(hex).toBeFocused();
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await loeschen(page, "Hausstil");
  await page.context().close();
});

test("Eigene Schriften: Jeder Knopf nennt seine Schrift, der Fokus bleibt, die Meldung auch nach der letzten (#4246)", async ({ browser }) => {
  const page = await einstellungen(browser);
  const schriften = karte(page).getByRole("region", { name: "Eigene Schriften" });
  const knopf = schriften.getByRole("button", { name: "Schriften hochladen" });
  const schrift = (schnitt: string) => ({ name: `Testschrift-${schnitt}.ttf`, mimeType: "font/ttf", buffer: Buffer.from(testschrift({ schnitt })) });
  const laden = async (...dateien: ReturnType<typeof schrift>[]) => {
    await schriften.getByLabel("Schriftdateien").setInputFiles(dateien);
    await schriften.getByRole("checkbox").check();
    await knopf.press("Enter");
  };
  const loeschen = async (name: string, bestaetigen: string) => {
    await schriften.getByRole("button", { name, exact: true }).press("Enter");
    await page.getByRole("dialog").getByRole("button", { name: bestaetigen }).press("Enter");
  };
  const geloescht = (text: string) => schriften.getByRole("status").filter({ hasText: text });

  await laden({ ...schrift("Regular"), buffer: Buffer.from("keine Schrift") });
  await expect(schriften.locator(".banner")).toContainText("Nicht hochgeladen: Testschrift-Regular.ttf");
  await fokusAuf(page, knopf);
  // Am Handy schiebt die neue Liste Knopf und Meldung nach unten; beide bleiben im Bild
  await page.setViewportSize({ width: 375, height: 812 });
  await laden(schrift("Regular"), schrift("Italic"), schrift("SemiBold"));
  await expect(schriften.getByRole("button", { name: "Alle 3 Schriften löschen" })).toBeVisible();
  await expect(schriften.locator(".banner")).toContainText("Hochgeladen: Testschrift A Regular");
  await fokusAuf(page, knopf);
  await expect(schriften.locator(".banner")).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1400, height: 1000 });
  // Der Knopf klebt weder am Häkchen darüber noch an der Meldung darunter. In einem Schritt gemessen: Die Seite kann noch rollen
  const abstand = await schriften.evaluate((bereich) => {
    const lage = (was: string) => bereich.querySelector(was)!.getBoundingClientRect();
    const senden = lage("button[type=submit]");
    return { oben: senden.top - lage(".checkbox-hinted").bottom, unten: lage(".banner").top - senden.bottom };
  });
  expect(abstand.oben).toBeGreaterThanOrEqual(12);
  expect(abstand.unten).toBeGreaterThanOrEqual(12);

  // Klappt das Löschen nicht, bleibt der Knopf und mit ihm der Fokus
  const italic = schriften.getByRole("button", { name: "Testschrift A Italic löschen", exact: true });
  const nachfrage = page.getByRole("dialog");
  await italic.press("Enter");
  await expect(nachfrage).toContainText("Kein eigenes Layout braucht nur diese Datei.");
  await aufrufScheitert(page);
  await nachfrage.getByRole("button", { name: "Schrift löschen" }).press("Enter");
  await expect(schriften.getByRole("alert")).toBeVisible();
  await fokusAuf(page, italic);
  // Eine Aktion zur Zeit: Solange eine gelöscht wird, lassen sich weder andere löschen noch neue hochladen, und umgekehrt
  await italic.press("Enter");
  await expect(nachfrage).toContainText("Kein eigenes Layout braucht nur diese Datei.");
  const weiter = await serverAnhalten(page);
  await nachfrage.getByRole("button", { name: "Schrift löschen" }).press("Enter");
  for (const name of ["Testschrift A Regular löschen", "Alle 3 Schriften löschen", "Schriften hochladen"])
    await expect(schriften.getByRole("button", { name, exact: true })).toBeDisabled();
  weiter();
  await fokusAuf(page, geloescht("Schrift „Testschrift A Italic“ gelöscht."));
  const hochladenWeiter = await serverAnhalten(page);
  await laden(schrift("Italic"));
  for (const name of ["Testschrift A Regular löschen", "Alle 2 Schriften löschen"])
    await expect(schriften.getByRole("button", { name, exact: true })).toBeDisabled();
  hochladenWeiter();
  await fokusAuf(page, knopf);
  await loeschen("Alle 3 Schriften löschen", "Alle Schriften löschen");
  await expect(schriften.getByText("Noch keine eigenen Schriften.")).toBeVisible();
  await fokusAuf(page, geloescht("Alle eigenen Schriften gelöscht."));
  // „Hochgeladen: …“ gilt nicht mehr, und nach dem Hochladen gilt „gelöscht“ nicht mehr
  await expect(schriften.locator(".banner")).toHaveCount(1);

  await laden(schrift("Regular"));
  await expect(schriften.locator(".banner")).toHaveText(/^Hochgeladen: Testschrift A Regular/);
  await loeschen("Testschrift A Regular löschen", "Schrift löschen");
  await expect(schriften.getByText("Noch keine eigenen Schriften.")).toBeVisible();
  await fokusAuf(page, geloescht("Schrift „Testschrift A Regular“ gelöscht."));
  await page.context().close();
});

test("Hochladen, dem Angebot zuordnen, in der Vorschau sehen und löschen", async ({ browser }) => {
  const page = await einstellungen(browser);
  await datei(page, "Rotes Angebot", `${await startvorlage(page)}\n${ROT}\n`);
  await expect(meldung(page)).toContainText("Geprüft und gespeichert");
  // Die Dateiauswahl ist danach wieder leer, für das nächste Layout
  await expect(hochladen(page).getByText("Keine Datei gewählt")).toBeVisible();
  const auswahl = await layoutFuer(page, "Angebot");
  try {
    await auswahl.selectOption({ label: "Rotes Angebot" });
    await expect(gespeichert(page)).toContainText("Gespeichert");

    await gehe(page, "/angebote/neu");
    await page.locator(".main > .page-head").getByRole("button", { name: "Vorschau", exact: true }).click();
    const bild = page.getByRole("dialog", { name: "Vorschau" }).locator(".sheet-page img").first();
    await expect(bild).toBeVisible();
    await expect.poll(() => vorschauSvg(bild)).toContain('fill="#d40000"');
  } finally {
    await gehe(page, "/einstellungen?bereich=gestaltung");
    const zeile = karte(page).getByRole("listitem").filter({ hasText: "Rotes Angebot" });
    await zeile.getByRole("button", { name: "Löschen" }).click();
    await page
      .getByRole("dialog", { name: /Layout „Rotes Angebot“ löschen\?/ })
      .getByRole("button", { name: "Layout löschen" })
      .click();
    await expect(karte(page).getByText("Rotes Angebot", { exact: true })).toHaveCount(0);
  }
  await expect(await layoutFuer(page, "Angebot")).toHaveValue("eingebaut:klar");
  await page.context().close();
});

test("Eigene Schrift (#1376): Layout vor der Schrift mit Hinweis, Schrift mit Lizenz hochladen, vor dem Löschen das Layout nennen", async ({ browser }) => {
  const page = await einstellungen(browser);
  await datei(page, "Hausschrift", `${await startvorlage(page)}\n#set text(font: "${TESTSCHRIFT_FAMILIE}")\n`);
  await expect(meldung(page)).toContainText("„testschrift a“, die nicht hochgeladen ist");
  const auswahl = await layoutFuer(page, "Angebot");
  const vorschau = async () => {
    await gehe(page, "/angebote/neu");
    await page.locator(".main > .page-head").getByRole("button", { name: "Vorschau", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Vorschau" });
    await expect(dialog.locator(".sheet-page img").first()).toBeVisible();
    return dialog;
  };
  const schriften = () => karte(page).getByRole("region", { name: "Eigene Schriften" });
  try {
    await auswahl.selectOption({ label: "Hausschrift" });
    await expect(gespeichert(page)).toContainText("Gespeichert");
    await expect((await vorschau()).locator(".banner-warn")).toContainText("„testschrift a“");

    await gehe(page, "/einstellungen?bereich=gestaltung");
    await schriften()
      .getByLabel("Schriftdateien")
      .setInputFiles([
        { name: "Testschrift-Regular.ttf", mimeType: "font/ttf", buffer: Buffer.from(testschrift()) },
        { name: "Testschrift-Italic.ttf", mimeType: "font/ttf", buffer: Buffer.from(testschrift({ schnitt: "Italic" })) },
        { name: "Testschrift-SemiBold.ttf", mimeType: "font/ttf", buffer: Buffer.from(testschrift({ schnitt: "SemiBold" })) },
        { name: "kaputt.ttf", mimeType: "font/ttf", buffer: Buffer.from("keine Schrift") },
      ]);
    const zeile = schriften().locator(".checkbox-hinted").filter({ hasText: "Lizenz der Schriften" });
    const lizenz = zeile.getByRole("checkbox");
    // Pflicht schon vor dem Absenden: `required` sagt es dem Screenreader (DESIGN.md › Gesperrte Knöpfe)
    await expect(lizenz).toHaveJSProperty("required", true);
    await expect(lizenz).toHaveAccessibleDescription(/^Ob die Lizenz das Einbetten erlaubt, prüfst du selbst\..*Dokumente\.$/);
    // Ohne Bestätigung der Lizenz lädt Haben nichts hoch
    await schriften().getByRole("button", { name: "Schriften hochladen" }).click();
    await expect(schriften().getByText("Bestätige die Lizenz")).toBeVisible();
    // Der Fehler steht unter der Beschriftung über dem Hinweis und wird zuerst vorgelesen, sobald der Fokus auf dem Kästchen liegt (#3158)
    await expect(lizenz).toBeFocused();
    await expect(lizenz).toHaveAccessibleDescription(/^Bestätige die Lizenz, sonst lädt Haben die Schriften nicht hoch\. Ob die Lizenz das Einbetten erlaubt/);
    expect((await zeile.locator(".field-error").boundingBox())!.y).toBeLessThan((await zeile.locator(".field-hint").boundingBox())!.y);
    await lizenz.check();
    await expect(lizenz).toHaveAccessibleDescription(/^Ob die Lizenz das Einbetten erlaubt, prüfst du selbst\..*Dokumente\.$/);
    await schriften().getByRole("button", { name: "Schriften hochladen" }).click();
    // Mehrere Schnitte auf einmal; eine kaputte Datei hält die anderen nicht auf
    const nachHochladen = schriften().locator(".banner").last();
    await expect(nachHochladen).toContainText("Hochgeladen: Testschrift A Regular, Testschrift A Italic, Testschrift A SmBld SemiBold");
    await expect(nachHochladen).toContainText("Nicht hochgeladen: kaputt.ttf");
    await expect(schriften().getByRole("listitem").filter({ hasText: "Testschrift-Italic.ttf" })).toBeVisible();
    // Ohne Italic findet das Layout die Familie weiter; die Rückfrage beim Löschen von Regular nennt es deshalb erst danach
    await schriften().getByRole("listitem").filter({ hasText: "Testschrift-Italic.ttf" }).getByRole("button", { name: "Löschen" }).click();
    await page
      .getByRole("dialog", { name: /Schrift „Testschrift A Italic“ löschen\?/ })
      .getByRole("button", { name: "Schrift löschen" })
      .click();
    await expect(schriften().getByRole("listitem").filter({ hasText: "Testschrift-Italic.ttf" })).toHaveCount(0);

    const dialog = await vorschau();
    await expect(dialog.locator(".sheet-page img").first()).toBeVisible();
    await expect(dialog.locator(".banner-warn")).toHaveCount(0);

    await gehe(page, "/einstellungen?bereich=gestaltung");
    // Zum Schluss alle auf einmal; die Rückfrage nennt das Layout, das die Familie dann nicht mehr fände
    await schriften()
      .getByRole("button", { name: /^Alle \d+ Schriften löschen$/ })
      .click();
    const rueckfrage = page.getByRole("dialog", { name: /^Alle \d+ Schriften löschen\?$/ });
    await expect(rueckfrage).toContainText("„Hausschrift“");
    await rueckfrage.getByRole("button", { name: "Alle Schriften löschen" }).click();
    await expect(schriften().getByText("Noch keine eigenen Schriften.")).toBeVisible();
  } finally {
    await gehe(page, "/einstellungen?bereich=gestaltung");
    await karte(page).getByRole("listitem").filter({ hasText: "Hausschrift" }).getByRole("button", { name: "Löschen" }).click();
    await page
      .getByRole("dialog", { name: /Layout „Hausschrift“ löschen\?/ })
      .getByRole("button", { name: "Layout löschen" })
      .click();
    await expect(karte(page).getByText("Hausschrift", { exact: true })).toHaveCount(0);
  }
  await page.context().close();
});

test("Ein Layout, das nur look.logoLeft kennt: Hinweis zu „Mitte“, der Knopf bleibt an, solange andere Belege mittig setzen", async ({ browser }) => {
  const page = await einstellungen(browser);
  // Wie ein Layout von vor look.logoPosition: die Stelle nur aus logoLeft
  const alt = (await startvorlage(page)).replaceAll("logoPosition", "logoAlt");
  await datei(page, "Altes Angebot", alt);
  await expect(meldung(page)).toContainText("Geprüft und gespeichert");
  try {
    await (await layoutFuer(page, "Angebot")).selectOption({ label: "Altes Angebot" });
    await expect(gespeichert(page)).toContainText("Gespeichert");
    await page.reload();
    await warteAufHydrierung(page);
    const blatt = page.getByRole("region", { name: "Logo und Blatt" });
    await expect(blatt).toContainText("Wirkt nicht auf Angebote: Das Layout „Altes Angebot“ verwendet look.logoPosition nicht. „Mitte“ steht dort rechts.");
    await expect(blatt.getByRole("group", { name: "Stelle des Logos" }).getByRole("button", { name: "Mitte", exact: true })).toBeEnabled();
  } finally {
    const zeile = karte(page).getByRole("listitem").filter({ hasText: "Altes Angebot" });
    await zeile.getByRole("button", { name: "Löschen" }).click();
    await page
      .getByRole("dialog", { name: /Layout „Altes Angebot“ löschen\?/ })
      .getByRole("button", { name: "Layout löschen" })
      .click();
    await expect(karte(page).getByText("Altes Angebot", { exact: true })).toHaveCount(0);
  }
  await page.context().close();
});

test("Eingebautes Layout mit Optionen: wählen, gesperrte Werte ausgegraut, Wahl bleibt gespeichert", async ({ browser }) => {
  const page = await einstellungen(browser);
  try {
    await kachel(page, "Atelier").getByRole("button", { name: "Verwenden" }).click();
    const fuss = karte(page).getByRole("group", { name: "Fuß (Atelier)" });
    const kerndaten = karte(page).getByRole("group", { name: "Kerndaten (Atelier)" });
    await expect(kerndaten.getByRole("button", { name: "Zweispaltig" })).toBeEnabled();
    await fuss.getByRole("button", { name: "In der Randspalte" }).click();
    await expect(fuss.getByRole("button", { name: "In der Randspalte" })).toHaveAttribute("aria-pressed", "true");
    // Zweispaltig geht nur mit dem Fuß unten
    await expect(kerndaten.getByRole("button", { name: "Zweispaltig" })).toBeDisabled();
    await karte(page).getByRole("button", { name: "Übernehmen" }).click();
    await expect(gespeichert(page)).toContainText("Gespeichert");
    await page.reload();
    await warteAufHydrierung(page);
    await expect(karte(page).getByRole("group", { name: "Fuß (Atelier)" }).getByRole("button", { name: "In der Randspalte" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  } finally {
    await kachel(page, "Klar").getByRole("button", { name: "Verwenden" }).click();
    await karte(page).getByRole("button", { name: "Übernehmen" }).click();
    await expect(karte(page).getByRole("group", { name: "Fuß (Atelier)" })).toHaveCount(0);
  }
  await page.context().close();
});

test("Ein Layout für alle Belegarten: wählen und übernehmen; weicht eine Belegart ab, zeigt es die Kachel", async ({ browser }) => {
  const page = await einstellungen(browser);
  const aktuell = (name: string) => kachel(page, name).locator(".layout-kachel-aktuell");
  try {
    await kachel(page, "Modern").getByRole("button", { name: "Verwenden" }).click();
    await karte(page).getByRole("button", { name: "Übernehmen" }).click();
    await expect(gespeichert(page)).toContainText("Gespeichert");
    await page.reload();
    await warteAufHydrierung(page);
    await expect(aktuell("Modern")).toHaveText("Aktuell: alle Belegarten");
    await expect(karte(page).locator("details.layouts-je-beleg")).not.toHaveAttribute("open");
    await (await layoutFuer(page, "Mahnung")).selectOption({ label: "Klar (eingebaut)" });
    await expect(gespeichert(page)).toContainText("Gespeichert");
    await page.reload();
    await warteAufHydrierung(page);
    await expect(aktuell("Modern")).toHaveText("Aktuell: Rechnung, Angebot, Bestätigung, Lieferschein");
    await expect(aktuell("Klar")).toHaveText("Aktuell: Mahnung");
  } finally {
    await kachel(page, "Klar").getByRole("button", { name: "Verwenden" }).click();
    await karte(page).getByRole("button", { name: "Übernehmen" }).click();
    await expect(aktuell("Klar")).toHaveText("Aktuell: alle Belegarten");
  }
  await page.context().close();
});

test("Die Downloads liefern die eingebauten Layouts, Beispieldaten, Feldvertrag und Anleitung", async ({ browser }) => {
  const page = await einstellungen(browser);
  expect(await startvorlage(page)).toContain("json(bytes(sys.inputs.data))");
  const beispiele = (await (await page.request.get("/api/belegvorlagen?datei=beispiele&art=mahnung")).json()) as { name: string }[];
  expect(beispiele.map((b) => b.name)).toContain("Mahnung");
  const vertrag = (await (await page.request.get("/api/belegvorlagen?datei=feldvertrag")).json()) as { version: number };
  expect(vertrag.version).toBe(1);
  expect(await (await page.request.get("/api/belegvorlagen?datei=anleitung")).text()).toContain('name: "belegvorlage"');
  await page.context().close();
});

test("Ein eingebautes Layout in einer Variante herunterladen und als eigenes hochladen", async ({ browser }) => {
  const page = await einstellungen(browser);
  await karte(page).getByRole("button", { name: "Eingebautes Layout herunterladen" }).click();
  const dialog = page.getByRole("dialog", { name: "Eingebautes Layout herunterladen" });
  await dialog.getByLabel("Layout", { exact: true }).selectOption({ label: "Atelier" });
  await dialog.getByRole("group", { name: "Belegart" }).getByRole("button", { name: "Belege" }).click();
  // Zweispaltig nur mit dem Fuß unten, wie in der Gestaltung
  await dialog.getByRole("group", { name: "Fuß (Atelier)" }).getByRole("button", { name: "In der Randspalte" }).click();
  await expect(dialog.getByRole("group", { name: "Kerndaten (Atelier)" }).getByRole("button", { name: "Zweispaltig" })).toBeDisabled();
  await dialog.getByRole("group", { name: "Fuß (Atelier)" }).getByRole("button", { name: "Unten" }).click();
  await dialog.getByRole("group", { name: "Kerndaten (Atelier)" }).getByRole("button", { name: "Zweispaltig" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Herunterladen" }).click()]);
  expect(download.suggestedFilename()).toBe("atelier-unten-zweispaltig-beleg.typ");
  await expect(dialog).toHaveCount(0);
  const quelltext = await readFile(await download.path(), "utf8");
  expect(quelltext).toContain('#let optionen = (fuss: "unten", kerndaten: "zweispaltig")');

  await datei(page, "Atelier zweispaltig", quelltext);
  await expect(meldung(page)).toContainText("Geprüft und gespeichert");
  const zeile = karte(page).getByRole("region", { name: "Eigene Layouts" }).getByRole("listitem").filter({ hasText: "Atelier zweispaltig" });
  await zeile.getByRole("button", { name: "Löschen" }).click();
  await page
    .getByRole("dialog", { name: /Layout „Atelier zweispaltig“ löschen\?/ })
    .getByRole("button", { name: "Layout löschen" })
    .click();
  await expect(zeile).toHaveCount(0);
  await page.context().close();
});

test("Alle Varianten eines oder aller eingebauten Layouts als ZIP herunterladen", async ({ browser }) => {
  const page = await einstellungen(browser);
  const laden = async (umfang: string, layout?: string) => {
    await karte(page).getByRole("button", { name: "Eingebautes Layout herunterladen" }).click();
    const dialog = page.getByRole("dialog", { name: "Eingebautes Layout herunterladen" });
    await dialog.getByRole("radio", { name: umfang }).check();
    if (layout) await dialog.getByLabel("Layout", { exact: true }).selectOption({ label: layout });
    else await expect(dialog.getByLabel("Layout", { exact: true })).toHaveCount(0);
    const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Herunterladen" }).click()]);
    return { name: download.suggestedFilename(), dateien: Object.keys(unzipSync(await readFile(await download.path()))) };
  };
  const atelier = await laden("Alle Varianten eines Layouts", "Atelier");
  expect(atelier.name).toBe("atelier-varianten.zip");
  expect(atelier.dateien).toHaveLength(6);
  expect(atelier.dateien).toContain("atelier-rechts-liste-mahnung.typ");
  const alle = await laden("Alle eingebauten Layouts");
  expect(alle.name).toBe("eingebaute-layouts.zip");
  expect(alle.dateien).toContain("klar/klar-klassisch-beleg.typ");
  expect(alle.dateien).toContain("atelier/atelier-unten-zweispaltig-mahnung.typ");
  await page.context().close();
});
