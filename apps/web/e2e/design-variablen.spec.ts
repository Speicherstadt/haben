import { expect, type Locator, type Page, test } from "@playwright/test";
import { THEMES, type ThemeId } from "../src/lib/theme.ts";
import { testStylesheet } from "./test-stylesheet.ts";
import { gehe } from "./warten.ts";

/**
 * Die Design-Variablen stehen in einer Ebene (`@layer tokens` in styles.css, DESIGN.md › Farben und Themes): Eine danach
 * geladene Datei ohne Ebene gewinnt in jeder Farbe, ohne deren Selektoren nachzubauen (#3278). Die Anmeldeseite lädt
 * styles.css auch ohne Daten.
 */
const EIGENE = {
  light: { "--accent": "#010203", "--ground": "#fefdfc" },
  dark: { "--accent": "#fcfdfe", "--ground": "#030201" },
} as const;
const regel = (selektor: string, werte: Record<string, string>) =>
  `${selektor} { ${Object.entries(werte)
    .map(([name, wert]) => `${name}: ${wert};`)
    .join(" ")} }`;

/** Die Anmeldeseite in Farbe und Modus; gibt das Wurzelelement zurück */
async function seiteIn(page: Page, theme: ThemeId, mode: "light" | "dark"): Promise<Locator> {
  await gehe(page, "/login");
  const html = page.locator("html");
  await html.evaluate((el, wahl) => Object.assign(el.dataset, wahl), { theme, mode });
  return html;
}

for (const { id, label } of THEMES)
  for (const mode of ["light", "dark"] as const) {
    const modus = mode === "dark" ? "dunkel" : "hell";

    // Stünde `color-scheme: light` neben der Ebene, zeichnete der Browser Datumswähler und Listen auch im dunklen Modus hell
    test(`${label} ${modus}: color-scheme folgt dem Modus`, async ({ page }) => {
      await expect(await seiteIn(page, id, mode)).toHaveCSS("color-scheme", mode);
    });

    test(`${label} ${modus}: eigenes CSS ohne Ebene setzt --accent und --ground`, async ({ page }) => {
      const html = await seiteIn(page, id, mode);
      const werte = () =>
        html.evaluate((el, namen) => Object.fromEntries(namen.map((name) => [name, getComputedStyle(el).getPropertyValue(name)])), Object.keys(EIGENE[mode]));
      const abWerk = await werte();
      for (const [name, wert] of Object.entries(EIGENE[mode])) expect(abWerk[name], `${name} ab Werk`).not.toBe(wert);

      await testStylesheet(page, `${regel(":root", EIGENE.light)}\n${regel('[data-mode="dark"]', EIGENE.dark)}`);

      expect(await werte()).toEqual(EIGENE[mode]);
    });
  }

/** Navigation wie in routes/_app.tsx und NavMenu.tsx; Anmeldeseite und Navigation laden dasselbe styles.css */
const NAVIGATION = `<nav class="nav">
  <a class="brand" href="#"><span class="brand-text">Haben<span class="brand-firma-voll">Muster GmbH</span></span></a>
  <button type="button" class="nav-toggle">Menü</button>
  <a class="nav-link" data-status="active" href="#">Rechnungen</a>
  <a class="nav-link" data-probe="link" href="#">Angebote</a>
  <div class="nav-user"><span class="nav-avatar">M</span><span class="nav-user-name">Max</span></div>
  <a class="nav-version" href="#">Haben 1.0.0</a>
</nav><div class="nav-mark-preview">Haben</div>`;

/** Wo hervorgehobene Schrift auf der Navigation steht, mit Zeiger darüber oder ohne; `nurHandy`: erst bis 860 px zu sehen */
const HERVORGEHOBEN: { ziel: string; zeiger?: true; nurHandy?: true; nurDesktop?: true }[] = [
  { ziel: ".nav .brand" },
  { ziel: ".nav .brand", zeiger: true },
  { ziel: ".brand-firma-voll", nurDesktop: true },
  { ziel: ".nav-mark-preview" },
  { ziel: '[data-probe="link"]', zeiger: true },
  { ziel: '.nav-link[data-status="active"]' },
  { ziel: ".nav-avatar" },
  { ziel: ".nav-user-name" },
  { ziel: ".nav-version", zeiger: true },
  { ziel: ".nav-toggle", nurHandy: true },
];

/** Die Fundstellen im Beleg wie in Fundstellen.tsx, dazu die Treffer der Suche, die der Viewer mit --pdf-highlight* färbt */
const BELEGANSICHT = `<div class="beleg-ansicht"><div class="fund-ebene">
  <div class="fund-box" data-probe="box"><button type="button" class="fund-nr">1</button></div>
  <div class="fund-box aktiv" data-probe="aktiv"><button type="button" class="fund-nr">2</button></div>
  <span data-probe="treffer"></span><span data-probe="treffer-aktuell"></span>
</div></div>`;
/** Die Treffer wie in der viewer.css des Viewers, die diese Seite nicht lädt; ohne Übergänge, sonst misst der Test eine Zwischenfarbe */
const VIEWER = `[data-probe="treffer"] { background: var(--pdf-highlight); }
[data-probe="treffer-aktuell"] { background: var(--pdf-highlight-current); outline: 2px solid var(--pdf-highlight-current-outline); }
* { transition: none !important; }`;
const FUND = { "--fund": "#010203", "--fund-ink": "#040506", "--fund-soft": "#fefdfc" };
const fundMischung = (anteil: number) => `color-mix(in srgb, ${FUND["--fund"]} ${anteil}%, transparent)`;
const FUNDSTELLEN: [ziel: string, eigenschaft: "color" | "background-color" | "outline-color" | "border-top-color", farbe: string][] = [
  ['[data-probe="box"]', "background-color", fundMischung(8)],
  ['[data-probe="box"]', "outline-color", fundMischung(80)],
  ['[data-probe="box"] .fund-nr', "color", FUND["--fund-ink"]],
  ['[data-probe="box"] .fund-nr', "background-color", FUND["--fund-soft"]],
  ['[data-probe="box"] .fund-nr', "border-top-color", fundMischung(45)],
  ['[data-probe="aktiv"]', "background-color", fundMischung(16)],
  ['[data-probe="aktiv"]', "outline-color", FUND["--fund"]],
  ['[data-probe="aktiv"] .fund-nr', "background-color", FUND["--fund"]],
  ['[data-probe="aktiv"] .fund-nr', "border-top-color", FUND["--fund"]],
  ['[data-probe="treffer"]', "background-color", fundMischung(16)],
  ['[data-probe="treffer-aktuell"]', "background-color", fundMischung(30)],
  ['[data-probe="treffer-aktuell"]', "outline-color", FUND["--fund"]],
];

/** Ersetzt den Inhalt der Seite; ohne style-Attribute und <style>, die sperrt die Content-Security-Policy des gebauten Servers */
const inhalt = (page: Page, html: string) =>
  page.evaluate((neu) => {
    document.body.innerHTML = neu;
  }, html);

/** Eine Farbe so, wie der Browser sie aufgelöst ausgibt */
const aufgeloest = (page: Page, farbe: string) =>
  page.evaluate((wert) => {
    const probe = document.createElement("span");
    probe.style.color = wert;
    document.body.append(probe);
    const ergebnis = getComputedStyle(probe).color;
    probe.remove();
    return ergebnis;
  }, farbe);

for (const { id, label } of THEMES)
  for (const mode of ["light", "dark"] as const) {
    const modus = mode === "dark" ? "dunkel" : "hell";

    test(`${label} ${modus}: --nav-ink-strong unter :root gilt überall auf der Navigation (#3279)`, async ({ page }) => {
      await seiteIn(page, id, mode);
      await inhalt(page, NAVIGATION);
      const farben = async () => {
        const gemessen: Record<string, string> = {};
        for (const handy of [false, true]) {
          await page.setViewportSize(handy ? { width: 375, height: 812 } : { width: 1280, height: 800 });
          for (const { ziel, zeiger, nurHandy, nurDesktop } of HERVORGEHOBEN) {
            if (handy ? nurDesktop : nurHandy) continue;
            const element = page.locator(ziel);
            if (zeiger) await element.hover();
            else await page.mouse.move(0, 799);
            gemessen[`${handy ? "Handy" : "Desktop"} ${ziel}${zeiger ? ":hover" : ""}`] = await element.evaluate((el) => getComputedStyle(el).color);
          }
        }
        return gemessen;
      };
      const abWerk = await farben();
      const alle = (farbe: string) => Object.fromEntries(Object.keys(abWerk).map((stelle) => [stelle, farbe]));
      expect(abWerk, "ab Werk weiß").toEqual(alle("rgb(255, 255, 255)"));

      await testStylesheet(page, regel(":root", { "--nav-ink-strong": "#010203" }));

      expect(await farben()).toEqual(alle("rgb(1, 2, 3)"));
    });

    test(`${label} ${modus}: --fund* unter :root gilt in der ganzen Belegansicht (#3279)`, async ({ page }) => {
      await seiteIn(page, id, mode);
      await inhalt(page, BELEGANSICHT);
      await testStylesheet(page, `${regel(":root", FUND)}\n${VIEWER}`);
      const gemessen: Record<string, string> = {};
      const erwartet: Record<string, string> = {};
      for (const [ziel, eigenschaft, farbe] of FUNDSTELLEN) {
        const stelle = `${ziel} ${eigenschaft}`;
        gemessen[stelle] = await page.locator(ziel).evaluate((el, name) => getComputedStyle(el).getPropertyValue(name), eigenschaft);
        erwartet[stelle] = await aufgeloest(page, farbe);
      }
      expect(gemessen).toEqual(erwartet);
    });
  }
