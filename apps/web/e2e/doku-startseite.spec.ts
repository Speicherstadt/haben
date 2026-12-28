import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

/**
 * Die Startseite der Doku (docs/index.md) zeigt jedes Bild hell und dunkel, ausgewählt per `#only-light` und
 * `#only-dark` am Bild. Ausgeblendet wird mit der Regel des Pakets @speicherstadt/docs; website/src/styles/startseite.css
 * darf sie nicht überstimmen. Die Regeln stehen, auf das hier Nötige gekürzt, in src/styles/content.css und showcase.css des Pakets
 * (Version in website/package.json).
 */
const PAKET = `:root[data-theme="light"] img[src$="#only-dark"],:root[data-theme="dark"] img[src$="#only-light"]{display:none}
.showcase-shot img,.showcase-phone img{display:block}
.showcase-shot img,.showcase-phones img{height:auto;max-width:100%}`;

const CSS = new URL("../../../website/src/styles/startseite.css", import.meta.url);

/** Die Bildflächen der Startseite, wie docs/index.md sie anlegt */
const FLAECHEN = ["showcase-shot showcase-shot--hero", "showcase-shot", "showcase-shot showcase-shot--crop", "showcase-phone"];

for (const [scheme, sichtbar, versteckt] of [
  ["light", "only-light", "only-dark"],
  ["dark", "only-dark", "only-light"],
] as const) {
  test(`Startseite der Doku: im Farbschema ${scheme} nur die Bilder mit #${sichtbar}`, async ({ page }) => {
    const css = await readFile(CSS, "utf8");
    const flaechen = FLAECHEN.map(
      (klasse) => `<div class="${klasse}"><img src="bild.png#only-light" alt=""><img src="bild-dunkel.png#only-dark" alt=""></div>`,
    ).join("");
    await page.setContent(
      `<!doctype html><html data-theme="${scheme}"><style>${PAKET}</style><style>${css}</style><body><div class="sl-markdown-content">${flaechen}</div></body></html>`,
    );
    const anzeige = (endung: string) =>
      page.evaluate((e) => [...document.querySelectorAll(`img[src$="#${e}"]`)].map((img) => getComputedStyle(img).display), endung);
    expect(await anzeige(versteckt), `#${versteckt} ausgeblendet`).toEqual(FLAECHEN.map(() => "none"));
    expect(await anzeige(sichtbar), `#${sichtbar} sichtbar`).toEqual(FLAECHEN.map(() => "block"));
  });
}

/**
 * Am Handy zeigt die Startseite die Aufnahmen vom Handy (390 px breit) höchstens 20rem breit, die Karten mindestens
 * 17,5rem. Mit größerer Schrift im Browser werden diese Maße breiter als eine schmale Spalte: Bild und
 * Karten wurden breiter als die Spalte, und die Seite ließ sich seitwärts schieben.
 */
test("Startseite der Doku: Handy-Aufnahmen und Karten bleiben in der Spalte, auch mit großer Schrift", async ({ page }) => {
  const css = await readFile(CSS, "utf8");
  await page.setViewportSize({ width: 360, height: 800 });
  await page.setContent(
    `<style>html{font-size:150%}body{margin:0}.sl-markdown-content{padding:0 16px}</style><style>${PAKET}</style><style>${css}</style>` +
      `<body><div class="sl-markdown-content">` +
      `<div class="showcase-shot"><img class="showcase-schmal" src="data:," width="390" height="844" alt=""></div>` +
      `<div class="showcase-cards"><div>Karte</div><div>Karte</div></div>` +
      `</div></body>`,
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
