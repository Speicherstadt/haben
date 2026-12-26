import { type Browser, expect, type Route, test } from "@playwright/test";
import { testClient } from "../src/server/test-db-client.ts";
import { databaseUrlFuer } from "./durchlaeufe.ts";
import { editor, gestaltungEinrichten } from "./gestaltung.ts";
import {
  datei,
  dateiWaehlen,
  eigene,
  erledigt,
  fokusAuf,
  hochladen,
  karte,
  loeschen,
  loeschenDruecken,
  meldung,
  OHNE_PFLICHTANGABEN,
  serverAnhalten,
  startvorlage,
} from "./layouts.ts";
import { bilder, gehe } from "./warten.ts";

/**
 * Gestaltung der Belege (#113), Liste der eigenen Layouts: Fokus und Meldungen nach Hochladen, Ersetzen, Umbenennen und
 * Löschen (#4225). Eigener Durchlauf mit eigener Firma (e2e/gestaltung.ts); in layouts.spec.ts läge „mit-daten“ über der
 * Grenze der Dauer (e2e/dauern.ts).
 */

gestaltungEinrichten();

const EINSTELLUNGEN = "/einstellungen?bereich=gestaltung";
const layouts = (browser: Browser) => editor(browser, { width: 1400, height: 1000 }, "ueberblendung", "hell", EINSTELLUNGEN);

test("Hochladen und Ersetzen ohne Pakete: Der Fokus bleibt auf dem Knopf, bei Fehler und Erfolg (#4225)", async ({ browser }) => {
  const page = await layouts(browser);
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
  const page = await layouts(browser);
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
  await naechstes.focus();
  loeschenWeiter();
  await expect(erledigt(page, "Gelöscht. Wo es zugeordnet war")).toBeVisible();
  await fokusAuf(page, naechstes);

  // Klappt das Löschen nicht, bleibt der Knopf und mit ihm der Fokus. Alle Aufrufe scheitern: Ein einzelner Abbruch träfe
  // auch die Vorschau, die nach dem vorigen Löschen noch lädt
  const scheitern = (route: Route) => route.abort();
  await page.route("**/_serverFn/**", scheitern);
  await loeschenDruecken(page, "Beistil");
  await expect(eigene(page).getByRole("alert")).toBeVisible();
  await page.unroute("**/_serverFn/**", scheitern);
  await fokusAuf(page, eigene(page).getByRole("button", { name: "Beistil löschen", exact: true }));

  // Mit dem letzten Layout ist auch die Liste weg, die Meldung bleibt
  await loeschen(page, "Beistil");
  await fokusAuf(page, erledigt(page, "Gelöscht. Wo es zugeordnet war"));
  await expect(karte(page).getByText("Noch keine eigenen Layouts.")).toBeVisible();
  await page.context().close();
});

test("Lange Liste: Der Knopf mit dem Fokus und die Meldung nach dem Ersetzen bleiben im Bild (#4225)", async ({ browser }) => {
  const sql = testClient(databaseUrlFuer("gestaltung-layouts"));
  try {
    const page = await layouts(browser);
    const vorlage = await startvorlage(page);
    await datei(page, "L1", vorlage);
    await expect(meldung(page)).toContainText("Geprüft und gespeichert");
    // Die übrigen sechs gleich in der Datenbank: Über die Oberfläche prüft Haben jedes einzeln, das kostet in der CI eine halbe Minute
    await sql`insert into beleg_layouts (name, art, source, sha256, schema_version, packages)
      select 'L' || nummer, art, source, sha256, schema_version, packages from beleg_layouts, generate_series(2, 7) nummer where name = 'L1'`;
    await gehe(page, EINSTELLUNGEN);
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
    // Ab sieben rollt die Liste: Die Zeile wandert ans Ende und wieder an den Anfang
    await umbenennen("L1", "L9");
    await umbenennen("L9", "L0");

    // Quer am Handy passen Zeile und Meldung nicht zugleich ins Bild
    await page.setViewportSize({ width: 844, height: 390 });
    await umbenennen("L0", "L1");
    await dateiWaehlen(page, eigene(page).getByRole("button", { name: "L1 ersetzen" }), `${vorlage}\n// geändert\n`);
    await expect(erledigt(page, "„L1“ geprüft und ersetzt.")).toBeVisible();
    await bilder(page);
    await expect(erledigt(page, "„L1“ geprüft und ersetzt.")).toBeInViewport({ ratio: 1 });
    await page.context().close();
  } finally {
    await sql`delete from beleg_layouts`;
    await sql.end();
  }
});
