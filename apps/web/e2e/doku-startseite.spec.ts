import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

/**
 * Die Startseite der Doku (docs/index.md) zeigt jedes Bild hell und dunkel, ausgewählt per `#only-light` und
 * `#only-dark` am Bild. Ausgeblendet wird mit den Regeln des Themes; docs/assets/stylesheets/startseite.css darf
 * sie nicht überstimmen. Die beiden Regeln stehen wörtlich so im gebauten Theme von Zensical 0.1.0
 * (requirements-docs.txt): site/assets/stylesheets/modern/main.*.min.css und palette.*.min.css.
 */
const THEME = `[data-md-color-scheme=default] img[src$="#gh-dark-mode-only"],[data-md-color-scheme=default] img[src$="#only-dark"]{display:none}
[data-md-color-scheme=slate] img[src$="#gh-light-mode-only"],[data-md-color-scheme=slate] img[src$="#only-light"]{display:none}`;

/** Die Bildflächen der Startseite, wie docs/index.md sie anlegt */
const FLAECHEN = ["showcase-shot showcase-shot--hero", "showcase-shot", "showcase-shot showcase-shot--crop", "showcase-phone"];

for (const [scheme, sichtbar, versteckt] of [
  ["default", "only-light", "only-dark"],
  ["slate", "only-dark", "only-light"],
] as const) {
  test(`Startseite der Doku: im Farbschema ${scheme} nur die Bilder mit #${sichtbar}`, async ({ page }) => {
    const css = await readFile(new URL("../../../docs/assets/stylesheets/startseite.css", import.meta.url), "utf8");
    const flaechen = FLAECHEN.map(
      (klasse) => `<div class="${klasse}"><img src="bild.png#only-light" alt=""><img src="bild-dunkel.png#only-dark" alt=""></div>`,
    ).join("");
    await page.setContent(
      `<style>${THEME}</style><style>${css}</style><body data-md-color-scheme="${scheme}"><article class="md-typeset">${flaechen}</article></body>`,
    );
    const anzeige = (endung: string) =>
      page.evaluate((e) => [...document.querySelectorAll(`img[src$="#${e}"]`)].map((img) => getComputedStyle(img).display), endung);
    expect(await anzeige(versteckt), `#${versteckt} ausgeblendet`).toEqual(FLAECHEN.map(() => "none"));
    expect(await anzeige(sichtbar), `#${sichtbar} sichtbar`).toEqual(FLAECHEN.map(() => "block"));
  });
}

/**
 * Am Handy zeigt die Startseite die Aufnahmen vom Handy (390 px breit) höchstens 16rem breit, die Karten mindestens
 * 14rem. Das Theme setzt 1rem auf 20 px (html: font-size 125 %), mit größerer Schrift im Browser auf mehr: Bild und
 * Karten wurden breiter als die Spalte, und die Seite ließ sich seitwärts schieben.
 */
test("Startseite der Doku: Handy-Aufnahmen und Karten bleiben in der Spalte, auch mit großer Schrift", async ({ page }) => {
  const css = await readFile(new URL("../../../docs/assets/stylesheets/startseite.css", import.meta.url), "utf8");
  await page.setViewportSize({ width: 360, height: 800 });
  await page.setContent(
    `<style>html{font-size:150%}body{margin:0}.md-typeset{padding:0 16px}</style><style>${css}</style>` +
      `<body data-md-color-scheme="default"><article class="md-typeset">` +
      `<div class="showcase-shot"><img class="showcase-schmal" src="data:," width="390" height="844" alt=""></div>` +
      `<div class="showcase-cards"><div>Karte</div><div>Karte</div></div>` +
      `</article></body>`,
  );
  const breiten = await page.evaluate(() => ({
    bild: document.querySelector("img")?.getBoundingClientRect().width ?? 0,
    karte: document.querySelector(".showcase-cards > div")?.getBoundingClientRect().width ?? 0,
    spalte: document.querySelector(".showcase-shot")?.getBoundingClientRect().width ?? 0,
    seite: document.documentElement.scrollWidth,
  }));
  expect(breiten.bild, "Bild nicht breiter als die Spalte").toBeLessThanOrEqual(breiten.spalte);
  expect(breiten.karte, "Karte nicht breiter als die Spalte").toBeLessThanOrEqual(breiten.spalte);
  expect(breiten.seite, "nichts zum seitwärts Schieben").toBeLessThanOrEqual(360);
});
