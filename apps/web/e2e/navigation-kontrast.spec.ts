import { readFileSync } from "node:fs";
import { expect, type Locator, test } from "@playwright/test";
import { THEMES } from "../src/lib/theme.ts";

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

/**
 * Die blassen Texte der Navigation (Gruppennamen, Rolle unter dem Namen, Version) tragen `opacity`; axe übergeht
 * den Gruppennamen (aria-hidden). Der Test rechnet den Kontrast selbst: Schriftfarbe mit Deckkraft auf `--nav`,
 * WCAG 2.2, 1.4.3, mindestens 4,5 : 1, in jeder Farbe hell und dunkel. Braucht keinen Server.
 */
const TEXTE = [".nav-group-label", ".nav-user-meta", ".nav-version", ".nav-link", ".nav-foot"];

for (const mode of ["light", "dark"]) {
  test(`blasse Texte der Navigation mit mindestens 4,5 : 1 (Modus ${mode})`, async ({ page }) => {
    const zuWenig: string[] = [];
    for (const { id } of THEMES) {
      await page.setContent(
        `<html data-theme="${id}" data-mode="${mode}"><style>${css}</style><body><nav class="nav">
          <a class="nav-link" href="#">Rechnungen</a>
          <div class="nav-group"><div class="nav-group-label">Verkauf</div></div>
          <div class="nav-foot"><div class="nav-user"><div class="nav-user-text"><span class="nav-user-name">Max</span>
          <span class="nav-user-meta">Geschäftsjahr 2026</span></div></div><a class="nav-version" href="#">Haben 1.0.0</a></div>
        </nav></body></html>`,
      );
      const werte = await page.evaluate((selektoren) => {
        const rgb = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
        const lum = ([r, g, b]: number[]) => {
          const c = [r!, g!, b!].map((v) => {
            const x = v / 255;
            return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
        };
        const nav = rgb(getComputedStyle(document.querySelector(".nav")!).backgroundColor);
        return selektoren.map((selektor) => {
          const el = document.querySelector<HTMLElement>(selektor)!;
          // Deckkraft aller Vorfahren bis zur Navigation zusammen
          let deckkraft = 1;
          for (let e: HTMLElement | null = el; e && !e.classList.contains("nav"); e = e.parentElement) deckkraft *= Number(getComputedStyle(e).opacity);
          const [r, g, b, a = 1] = rgb(getComputedStyle(el).color);
          const alpha = a * deckkraft;
          const sichtbar = [r!, g!, b!].map((v, i) => v * alpha + nav[i]! * (1 - alpha));
          const [hell, dunkel] = [lum(sichtbar), lum(nav)].sort((x, y) => y - x);
          return { selektor, kontrast: (hell! + 0.05) / (dunkel! + 0.05) };
        });
      }, TEXTE);
      for (const { selektor, kontrast } of werte) if (kontrast < 4.5) zuWenig.push(`${id} ${mode} ${selektor}: ${kontrast.toFixed(2)} : 1`);
    }
    expect(zuWenig).toEqual([]);
  });
}

const farben = (ziel: Locator, namen: string[]) => ziel.evaluate((el, namen) => namen.map((name) => getComputedStyle(el).getPropertyValue(name).trim()), namen);

for (const { id } of THEMES) {
  for (const mode of ["light", "dark"]) {
    test(`${id} ${mode}: Navigation und Fundstellen übernehmen eigene Farben aus :root (#3279)`, async ({ page }) => {
      await page.setContent(
        `<html data-theme="${id}" data-mode="light"><style>${css}</style><body>
        <nav class="nav">
          <a class="brand" href="#">Haben<span class="brand-firma-voll">Muster GmbH</span></a>
          <button class="nav-toggle">Menü</button>
          <a class="nav-link" data-status="active" href="#">Belege</a>
          <a class="nav-link" href="#">Bank</a>
          <span class="nav-avatar">M</span><span class="nav-user-name">Max</span>
          <a class="nav-version" href="#">Haben 1.0</a>
          <button class="nav-link nav-rail-trigger" data-active="true">B</button>
        </nav>
        <div class="nav-mark-preview">Haben</div>
        <div class="beleg-ansicht">
          <div class="fund-box aktiv"><button class="fund-nr">1</button></div>
          <div class="fund-box"><button class="fund-nr">2</button></div>
        </div></body></html>`,
      );
      const html = page.locator("html");
      const beleg = page.locator(".beleg-ansicht");
      // Das Papier bleibt weiß. Auch im dunklen Modus gelten die Akzente des hellen Themes.
      const akzente = await farben(html, ["--accent", "--accent-ink", "--accent-soft"]);
      await html.evaluate((el, modus) => el.setAttribute("data-mode", modus), mode);
      expect(await farben(beleg, ["--fund", "--fund-ink", "--fund-soft"])).toEqual(akzente);
      await expect(page.locator(".brand")).toHaveCSS("color", "rgb(255, 255, 255)");

      const farbe = "rgb(171, 205, 239)";
      const fund = "rgb(18, 52, 86)";
      await page.addStyleTag({ content: `:root { --nav-ink-strong: ${farbe}; --fund: ${fund}; --fund-ink: #234567; --fund-soft: #fedcba; }` });
      for (const ziel of [".brand", ".brand-firma-voll", ".nav-mark-preview", ".nav-link[data-status]", ".nav-avatar", ".nav-user-name"]) {
        await expect(page.locator(ziel)).toHaveCSS("color", farbe);
      }
      for (const ziel of [".brand", "a.nav-link:not([data-status])", ".nav-version"]) {
        await page.locator(ziel).hover();
        await expect(page.locator(ziel)).toHaveCSS("color", farbe);
      }
      await expect(beleg.locator(".fund-box.aktiv")).toHaveCSS("outline-color", fund);
      await expect(beleg.locator(".aktiv .fund-nr")).toHaveCSS("background-color", fund);
      await expect(beleg.locator(".fund-nr").last()).toHaveCSS("color", "rgb(35, 69, 103)");
      await expect(beleg.locator(".fund-nr").last()).toHaveCSS("background-color", "rgb(254, 220, 186)");
      await expect(beleg).toHaveCSS("--pdf-highlight-current-outline", fund);
      await html.evaluate((el) => el.setAttribute("data-nav", "collapsed"));
      await expect(page.locator(".nav-rail-trigger")).toHaveCSS("color", farbe);
      await page.setViewportSize({ width: 375, height: 812 });
      await expect(page.locator(".nav-toggle")).toHaveCSS("color", farbe);
    });
  }
}
