import { rmSync, writeFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { PORTAL_ANSTEHEND } from "./sso-helfer.ts";
import { warteAufHydrierung } from "./warten.ts";

/*
 * Firmenportal (#504, Stufe 2) im SSO-Durchlauf (playwright.sso-only.config.ts): Das Firmenportal auf Port 3217 kennt diese
 * Instanz als „Studio Nord“ (Inhaber-Gruppe haben-inhaber) und zwei andere, die es nicht geben muss. Die Instanz hat
 * HABEN_FIRMENPORTAL_URL. Läuft nach sso-only.spec.ts (Projekt mit Abhängigkeit in der Konfiguration), das eine frische
 * Instanz braucht; die Anmeldung hier richtet die Instanz ein, falls sie es noch nicht ist.
 */

const BASE = `${process.env.E2E_SERVER_COMMAND ? "https" : "http"}://localhost:3218`;
/** Wie in playwright.sso-only.config.ts */
const PORTAL = `${process.env.E2E_SERVER_COMMAND ? "https" : "http"}://localhost:3217`;

/**
 * Better Auth lässt je Adresse nur 3 Anmeldeversuche in 10 Sekunden zu und liest sie aus X-Forwarded-For (wie in
 * sso-only.spec.ts); jede Anmeldung kommt deshalb von einer eigenen Adresse (203.0.113.0/24, TEST-NET-3)
 */
let starts = 0;
async function eigeneAdresse(page: Page) {
  starts += 1;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `203.0.113.${starts}` });
}

async function habenAnmelden(page: Page, groups: string) {
  await page.goto(`${BASE}/login`, { timeout: 120_000 });
  await warteAufHydrierung(page);
  await eigeneAdresse(page);
  await page.getByRole("button", { name: /^Mit Test-SSO (einrichten|anmelden)$/ }).click();
  await anbieter(page, "inhaberin@example.de", groups);
  await page.waitForURL(`${BASE}/`);
}

async function anbieter(page: Page, email: string, groups: string) {
  await expect(page.getByRole("heading", { name: "Testanbieter" })).toBeVisible();
  await page.getByLabel("E-Mail").fill(email);
  await page.getByLabel("Gruppen").fill(groups);
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
}

async function portalAnmelden(browser: Browser, groups: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  // Ohne Sitzung geht das Firmenportal gleich zum Anmeldedienst, ohne eigene Seite davor
  await page.goto(`${PORTAL}/`);
  await anbieter(page, "person@example.de", groups);
  return page;
}

async function ohneVerstoesse(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    // Knöpfe blenden ihre Fläche über --fade (0,15 s) über; axe soll den Endzustand messen, ohne Übergang gleich
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    expect((await new AxeBuilder({ page }).analyze()).violations, colorScheme).toEqual([]);
  }
}

/**
 * Kanten auf der Seite: Marke, Überschrift und Kacheln der Firmen links am Inhalt der Karte, Knöpfe rechts daran
 * (Rückmeldung in #1006); `knopf` ist der Knopf, der rechts stehen soll
 */
async function kanten(page: Page, knopf: string) {
  return page.evaluate((auswahl) => {
    const rechteck = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const karte = document.querySelector(".karte")!;
    const stil = getComputedStyle(karte);
    const k = karte.getBoundingClientRect();
    const links = k.left + Number.parseFloat(stil.borderLeftWidth) + Number.parseFloat(stil.paddingLeft);
    const rechts = k.right - Number.parseFloat(stil.borderRightWidth) - Number.parseFloat(stil.paddingRight);
    const kacheln = document.querySelector(".firma-zeichen");
    return {
      zeichen: Math.round(rechteck(".zeichen").left - links),
      ueberschrift: Math.round(rechteck("h1").left - links),
      kachel: kacheln ? Math.round(kacheln.getBoundingClientRect().left - links) : 0,
      knopf: Math.round(rechteck(auswahl).right - rechts),
    };
  }, knopf);
}

const firmen = (page: Page) => page.getByRole("region", { name: "Firma wählen" }).getByRole("listitem").getByRole("link");

test.describe.configure({ mode: "serial" });

test("Firmenportal: Anmeldung zeigt nur die Firmen aus den eigenen Inhaber-Gruppen", async ({ browser }) => {
  const page = await portalAnmelden(browser, "familie, haben-inhaber, haben-sued-inhaber, haben-west-steuerberatung");
  await page.waitForURL(`${PORTAL}/`);
  // Logo oder Initiale vor dem Namen sind nur Schmuck (aria-hidden), der Name des Links bleibt der Name der Firma
  await expect(firmen(page)).toHaveCount(2);
  await expect(firmen(page).nth(0)).toHaveAccessibleName("Studio Nord");
  await expect(firmen(page).nth(1)).toHaveAccessibleName("Werkstatt Süd");
  // Der Link startet in Haben gleich die SSO-Anmeldung
  await expect(firmen(page).first()).toHaveAttribute("href", `${BASE}/login?anmelden=sso`);
  await expect(page.getByText("Angemeldet als person@example.de")).toBeVisible();
  await expect(page.getByText("Atelier West")).toHaveCount(0);
  await ohneVerstoesse(page);
  expect(await kanten(page, ".fuss .btn")).toEqual({ zeichen: 0, ueberschrift: 0, kachel: 0, knopf: 0 });
  await page.setViewportSize({ width: 375, height: 812 });
  await ohneVerstoesse(page);
  // Am Handy bricht der Fuß um, „Abmelden“ bleibt rechts
  expect(await kanten(page, ".fuss .btn")).toEqual({ zeichen: 0, ueberschrift: 0, kachel: 0, knopf: 0 });
  await page.context().close();
});

test("Firmenportal: nach einem Abbruch steht „Mit … anmelden“ rechts wie die übrigen Aktionen", async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  // Ein Abbruch beim Anmeldedienst kommt mit error zurück; die Seite bietet den nächsten Versuch an
  await page.goto(`${PORTAL}/callback?error=access_denied&state=abgebrochen`);
  await expect(page.getByRole("link", { name: "Mit Test-SSO anmelden" })).toBeVisible();
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 812 });
    expect(await kanten(page, ".aktionen .btn"), `${width}px`).toEqual({ zeichen: 0, ueberschrift: 0, kachel: 0, knopf: 0 });
  }
  await page.context().close();
});

test("Firmenportal: Kachel mit Logo oder in der Farbe der Firma (#1036)", async ({ browser }) => {
  const page = await portalAnmelden(browser, "haben-inhaber, haben-sued-inhaber");
  await page.waitForURL(`${PORTAL}/`);
  // Studio Nord zeigt sein Logo statt des Buchstabens, vom Firmenportal selbst ausgeliefert
  const logo = firmen(page).nth(0).locator("img.firma-logo");
  await expect(logo).toBeVisible();
  await expect(logo).toHaveAttribute("src", /^\/zeichen\/[0-9a-f]{16}\.png$/);
  expect(await logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  // Werkstatt Süd: Anfangsbuchstabe auf der eigenen Farbe, weiße Schrift (inkOnAccent)
  const kachel = firmen(page).nth(1).locator(".firma-zeichen");
  await expect(kachel).toHaveText("W");
  await expect(kachel).toHaveCSS("background-color", "rgb(180, 83, 9)");
  await expect(kachel).toHaveCSS("color", "rgb(255, 255, 255)");
  // Die Links heißen weiter nur wie die Firmen
  await expect(firmen(page).nth(0)).toHaveAccessibleName("Studio Nord");
  await expect(firmen(page).nth(1)).toHaveAccessibleName("Werkstatt Süd");
  await ohneVerstoesse(page);
  // Das Logo bündig wie die Kacheln mit Buchstaben, am Desktop und am Handy
  expect(await kanten(page, ".fuss .btn")).toEqual({ zeichen: 0, ueberschrift: 0, kachel: 0, knopf: 0 });
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await kanten(page, ".fuss .btn")).toEqual({ zeichen: 0, ueberschrift: 0, kachel: 0, knopf: 0 });
  // Ohne Sitzung gibt es das Logo nicht
  const adresse = await logo.getAttribute("src");
  // Im Produktionslauf mit dem TLS-Testzertifikat (sso-tls.ts): Die Anfrage aus dem Kontext prüft es selbst, nicht Chromium
  const fremd = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
  expect((await fremd.request.get(`${PORTAL}${adresse}`, { maxRedirects: 0 })).status()).toBe(404);
  await fremd.context().close();
  await page.context().close();
});

test("Firmenportal: Logos jeder Form bleiben in ihrer Kachel, skaliert wie in Haben (#1036)", async ({ browser }) => {
  const page = await portalAnmelden(browser, "haben-inhaber, haben-ost-inhaber, haben-klein-inhaber, haben-gross-inhaber, haben-voll-inhaber");
  await page.waitForURL(`${PORTAL}/`);
  // Breite und Höhe der erfundenen Logos aus test-logos.ts
  const logos: [firma: string, breite: number, hoehe: number][] = [
    ["Bäckerei Ost", 120, 360],
    ["Kanzlei Klein", 16, 16],
    ["Lager Groß", 1024, 1024],
    ["Studio Nord", 480, 120],
    ["Zentrale Voll", 256, 256],
  ];
  await expect(firmen(page)).toHaveCount(logos.length);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 812 });
    for (const [firma, breite, hoehe] of logos) {
      const logo = page.getByRole("link", { name: firma }).locator("img.firma-logo");
      await expect(logo).toBeVisible();
      const mass = await logo.evaluate((img: HTMLImageElement) => {
        const bild = img.getBoundingClientRect();
        const zeile = img.closest("a")!.getBoundingClientRect();
        const stil = getComputedStyle(img);
        return {
          kachel: [Math.round(bild.width), Math.round(bild.height)],
          natur: [img.naturalWidth, img.naturalHeight],
          fit: stil.objectFit,
          innen: stil.paddingTop,
          flaeche: stil.backgroundColor,
          inZeile: bild.top >= zeile.top && bild.bottom <= zeile.bottom,
        };
      });
      // Jede Form in derselben quadratischen Kachel, eingepasst statt beschnitten oder darüber hinaus
      expect(mass, `${firma}, ${width}px`).toEqual({
        kachel: [32, 32],
        natur: [breite, hoehe],
        fit: "contain",
        innen: "3px",
        flaeche: "rgb(255, 255, 255)",
        inZeile: true,
      });
    }
    expect(await kanten(page, ".fuss .btn"), `${width}px`).toEqual({ zeichen: 0, ueberschrift: 0, kachel: 0, knopf: 0 });
  }
  await ohneVerstoesse(page);
  await page.context().close();
});

test("Firmenportal: überfällige Rechnungen und nächste Frist, nur bei den eigenen Firmen (#4220)", async ({ browser }) => {
  const angabe = (ueberfaelligeRechnungen: number, name: string, tag: string) => ({
    stand: new Date().toISOString(),
    ueberfaelligeRechnungen,
    naechsteFrist: { name, tag },
  });
  const angaben = {
    "https://west.example.de": angabe(3, "Umsatzsteuer-Voranmeldung Dezember 2026", "2999-01-11"),
    "https://klein.example.de": angabe(41, "Gewerbesteuererklärung 2025", "2999-02-28"),
  };
  const page = await portalAnmelden(browser, "haben-west-inhaber, haben-ost-inhaber");
  await page.waitForURL(`${PORTAL}/`);
  // Ohne die Datei steht nur der Name da
  await expect(firmen(page).nth(0)).toHaveText("AAtelier West");
  try {
    writeFileSync(PORTAL_ANSTEHEND, JSON.stringify(angaben));
    // Das laufende Firmenportal liest die Datei alle paar Sekunden
    await expect(async () => {
      await page.reload();
      await expect(page.getByText("3 Rechnungen überfällig")).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 20_000 });
    await expect(page.getByText("Nächste Frist am 11.01.2999: Umsatzsteuer-Voranmeldung Dezember 2026")).toBeVisible();
    // Was im Link zu sehen ist, steht auch in seinem Namen (WCAG 2.5.3), der Name der Firma zuerst
    await expect(firmen(page).nth(0)).toHaveAccessibleName(/^Atelier West 3 Rechnungen überfällig Nächste Frist am 11\.01\.2999: .* Stand /);
    await expect(firmen(page).nth(1)).toHaveAccessibleName("Bäckerei Ost");
    const html = await page.content();
    for (const fremd of ["Kanzlei Klein", "klein.example.de", "41 Rechnungen", "Gewerbesteuer"]) expect(html).not.toContain(fremd);
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 812 });
      await ohneVerstoesse(page);
      expect(await kanten(page, ".fuss .btn"), `${width}px`).toEqual({ zeichen: 0, ueberschrift: 0, kachel: 0, knopf: 0 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width}px`).toBe(0);
    }
  } finally {
    rmSync(PORTAL_ANSTEHEND, { force: true });
  }
  await page.context().close();
});

test("Firmenportal: die Steuerberatung sieht keine Firma", async ({ browser }) => {
  const page = await portalAnmelden(browser, "haben-steuerberatung, haben-sued-steuerberatung");
  await page.waitForURL(`${PORTAL}/`);
  await expect(page.getByText("in keiner Firma als Inhaber")).toBeVisible();
  await expect(firmen(page)).toHaveCount(0);
  await page.context().close();
});

test("Firmenportal: mit genau einer Firma geht es nach der Anmeldung direkt dorthin", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${PORTAL}/`);
  // Die Instanz gibt es nicht: Geprüft wird, dass der Browser sie aufruft, nicht was er dort lädt. Eine abgefangene
  // Route auf die fremde Adresse lud in der CI nach der Weiterleitung statt der Seite chrome-error://
  const ziel = page.waitForRequest("https://sued.example.de/login?anmelden=sso");
  await anbieter(page, "sued@example.de", "haben-sued-inhaber");
  await ziel;
  await context.close();
});

test("Aus dem Firmenportal in eine Firma, ohne Klick auf der Login-Seite von Haben", async ({ browser }) => {
  const page = await portalAnmelden(browser, "haben-inhaber, haben-sued-inhaber");
  await page.waitForURL(`${PORTAL}/`);
  await eigeneAdresse(page);
  await firmen(page).filter({ hasText: "Studio Nord" }).click();
  // Haben startet die Anmeldung selbst; der Testanbieter fragt ohne eigene Sitzung noch einmal
  await anbieter(page, "inhaberin@example.de", "haben-inhaber");
  await page.waitForURL(`${BASE}/`);
  await expect(page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name: "Zum Firmenportal" })).toBeVisible();
  await page.context().close();
});

test("Haben: „Zum Firmenportal“ führt ins Firmenportal, ohne aufzuklappen, und zurück zur Firma", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await habenAnmelden(page, "haben-inhaber");
  const nav = page.getByRole("navigation", { name: "Hauptnavigation" });
  // Mit Firmenportal heißt die Zeile nicht „Firma wechseln“: Sie klappt nichts auf, sondern führt aus Haben hinaus
  const wechseln = nav.getByRole("link", { name: "Zum Firmenportal" });
  await expect(wechseln).toHaveAttribute("href", `${PORTAL}/?von=haben`);
  await expect(nav.getByText("Firma wechseln")).toHaveCount(0);
  // Mit dem Gebäude davor steht der Text bündig mit „Übersicht“ und den Menüpunkten (Rückmeldung in #1006)
  const links = (ort: import("@playwright/test").Locator) => ort.evaluate((el) => Math.round(el.getBoundingClientRect().left));
  expect(await links(wechseln.locator(".firma-wechsler-text"))).toBe(await links(nav.getByRole("link", { name: "Übersicht" }).locator(".nav-collapse-label")));
  await expect(wechseln).not.toHaveAttribute("target");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // In der eingeklappten Seitenleiste (#939) ein einzelnes Symbol mit demselben Ziel, ohne Flyout
  await nav.getByRole("button", { name: "Seitenleiste einklappen" }).click();
  const symbol = nav.getByRole("link", { name: "Zum Firmenportal" });
  await expect(symbol).toHaveAttribute("href", `${PORTAL}/?von=haben`);
  // Hinweis statt title wie bei den übrigen Symbolen ohne Unterpunkte (#1018)
  await symbol.hover();
  await expect(symbol.getByText("Zum Firmenportal")).toBeVisible();
  await expect(nav.getByRole("button", { name: /Firma wechseln|Zum Firmenportal/ })).toHaveCount(0);
  await nav.getByRole("button", { name: "Seitenleiste ausklappen" }).click();

  await wechseln.click();
  await anbieter(page, "inhaberin@example.de", "haben-inhaber, haben-sued-inhaber");
  await page.waitForURL(`${PORTAL}/`);
  await firmen(page).filter({ hasText: "Studio Nord" }).click();
  await page.waitForURL(`${BASE}/`);
  await expect(nav.getByRole("link", { name: "Zum Firmenportal" })).toBeVisible();

  // Abmelden im Firmenportal: danach eine Seite „abgemeldet“, keine sofortige neue Anmeldung
  await page.goto(`${PORTAL}/`);
  await page.getByRole("button", { name: "Abmelden" }).click();
  await page.waitForURL(`${PORTAL}/?abgemeldet`);
  // Der Testanbieter bietet keine Abmeldung an: Die Seite sagt, dass man dort angemeldet bleibt
  await expect(page.getByText("Du bist im Firmenportal abgemeldet. Bei Test-SSO bist du weiter angemeldet")).toBeVisible();
  await expect(page.getByRole("link", { name: "Wieder anmelden" })).toBeVisible();
  // „Wieder anmelden“ steht rechts wie die Aktion eines Dialogs, auch am Handy
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 812 });
    expect(await kanten(page, ".aktionen .btn"), `${width}px`).toEqual({ zeichen: 0, ueberschrift: 0, kachel: 0, knopf: 0 });
  }
  await context.close();
});

test("Haben: aus Haben zeigt das Firmenportal auch mit nur einer Firma die Liste, statt zurückzuleiten", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await habenAnmelden(page, "haben-inhaber");
  await page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link", { name: "Zum Firmenportal" }).click();
  await anbieter(page, "inhaberin@example.de", "haben-inhaber");
  await page.waitForURL(`${PORTAL}/`);
  await expect(firmen(page)).toHaveCount(1);
  await expect(firmen(page).first()).toHaveAccessibleName("Studio Nord");
  await context.close();
});
