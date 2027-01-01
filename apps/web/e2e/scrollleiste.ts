import { chromium, expect, type Page, test } from "@playwright/test";

/**
 * Klassische Scrollleiste (Windows, Linux, macOS mit „Rollbalken immer anzeigen“, #1152): Playwright blendet Scrollleisten
 * sonst aus. Ein eigener Browser, weil sich das je Test nicht umstellen lässt (wie in vorschau.spec.ts); mit den
 * launchOptions der Konfiguration, damit PLAYWRIGHT_CHROMIUM_EXECUTABLE auch hier gilt.
 * Angemeldet wie die übergebene Seite.
 */
export async function mitScrollleiste(angemeldet: Page, baseURL: string | undefined, viewport: { width: number; height: number }) {
  const browser = await chromium.launch({ ...test.info().project.use.launchOptions, ignoreDefaultArgs: ["--hide-scrollbars"] });
  const context = await browser.newContext({ baseURL, viewport, storageState: await angemeldet.context().storageState() });
  const seite = await context.newPage();
  return {
    seite,
    breite: (width: number, height = viewport.height) => seite.setViewportSize({ width, height }),
    /** Spalten von .editor-grid: 1 untereinander, 2 nebeneinander */
    spalten: () => seite.locator(".editor-grid").evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length),
    scrollleiste: () => seite.evaluate(() => window.innerWidth - document.documentElement.clientWidth),
    einklappen: async (zu: "einklappen" | "ausklappen") => {
      await seite
        .getByRole("navigation", { name: "Hauptnavigation" })
        .getByRole("button", { name: `Seitenleiste ${zu}` })
        .click();
      if (zu === "einklappen") await expect(seite.locator("html")).toHaveAttribute("data-nav", "collapsed");
      else await expect(seite.locator("html")).not.toHaveAttribute("data-nav", "collapsed");
    },
    schliessen: () => browser.close(),
  };
}
