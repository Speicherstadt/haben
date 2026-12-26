import { expect, type Page, test } from "@playwright/test";
import { SESSION } from "./daten.ts";
import { bilder, gehe, warteAufSeite } from "./warten.ts";

/*
 * Rollposition beim Neuladen und beim Seitenwechsel (lib/rollposition.ts): Nach dem Speichern lädt die Seite ihre Daten
 * mit `router.invalidate()` neu und bleibt dabei stehen, auch wenn die Person währenddessen weiterrollt. Zurück und Vor
 * stellen die Position wieder her, eine neue Seite beginnt oben.
 * Die lesenden Server-Funktionen hält der Test im Browser an, bis die Seite gerollt ist.
 */
test.use({ storageState: SESSION, viewport: { width: 1280, height: 600 } });

const NUMMERN = "/einstellungen?bereich=rechnungen";

const position = (page: Page) => page.evaluate(() => Math.round(scrollY));
const hauptnavigation = (page: Page) => page.getByRole("navigation", { name: "Hauptnavigation" });

/** Rollt das Fenster oder den Bereich `selector`; erst nach dem scroll-Ereignis merkt sich der Router die Position */
async function rolle(page: Page, y: number, selector = "html"): Promise<void> {
  const erreicht = await page.locator(selector).evaluate(
    (element, ziel) =>
      new Promise<number>((fertig) => {
        document.addEventListener("scroll", () => fertig(Math.round(element.scrollTop)), { once: true, capture: true });
        element.scrollTo(0, ziel);
      }),
    y,
  );
  expect(erreicht).toBe(y);
}

/** Löst mit `aktion` das Neuladen aus und führt `waehrenddessen` aus, bevor der Server eine Leseanfrage beantwortet */
async function neuLaden(page: Page, aktion: () => Promise<unknown>, waehrenddessen: () => Promise<void>): Promise<void> {
  const frei = Promise.withResolvers<void>();
  await page.route("**/_serverFn/**", async (route) => {
    // Speichern geht durch, nur das Laden wartet
    if (route.request().method() === "GET") await frei.promise;
    await route.continue();
  });
  const laden = page.waitForRequest((anfrage) => anfrage.url().includes("/_serverFn/") && anfrage.method() === "GET");
  await aktion();
  await laden;
  await waehrenddessen();
  frei.resolve();
  // Erst wenn die angehaltenen Anfragen weitergelaufen sind; sonst trifft route.continue() eine schon abgemeldete Route
  await page.unrouteAll({ behavior: "wait" });
  await warteAufSeite(page);
}

/** Speichert die Kundennummern unverändert und rollt nach `ziel`, bevor die Seite neu geladen hat */
async function speichernUndRollen(page: Page, ziel: number): Promise<void> {
  const karte = page.getByRole("form", { name: "Kundennummern" });
  await neuLaden(
    page,
    () => karte.getByRole("button", { name: "Kundennummern speichern" }).click(),
    () => rolle(page, ziel),
  );
  // Die Meldung steht im Bild, sie rollt die Seite also nicht selbst (NoticeBanner)
  await expect(karte.getByRole("status")).toBeInViewport({ ratio: 1 });
  await bilder(page);
}

type Router = { invalidate: (optionen: { sync: boolean }) => Promise<void> };
const invalidate = (page: Page) => page.evaluate(() => void (window as unknown as { __TSR_ROUTER__: Router }).__TSR_ROUTER__.invalidate({ sync: true }));

test("Wer nach dem Speichern weiterrollt, bleibt dort, und „Zurück“ führt wieder dorthin", async ({ page }) => {
  await gehe(page, NUMMERN);
  await rolle(page, 40);
  await speichernUndRollen(page, 180);
  expect(await position(page)).toBe(180);

  await hauptnavigation(page).getByRole("link", { name: "Rechnungen", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Rechnungen", level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Kundennummern" })).toBeVisible();
  await expect.poll(() => position(page)).toBe(180);
});

test("Auch wer beim Speichern ganz oben stand, bleibt, wohin er gerollt ist", async ({ page }) => {
  await gehe(page, NUMMERN);
  await speichernUndRollen(page, 180);
  expect(await position(page)).toBe(180);
});

test("Wartet das Neuladen auf alle Daten, bleibt die Seite auch dann stehen, mehrmals nacheinander", async ({ page }) => {
  await gehe(page, NUMMERN);
  await rolle(page, 300);
  for (const ziel of [900, 500]) {
    await neuLaden(
      page,
      () => invalidate(page),
      () => rolle(page, ziel),
    );
    await bilder(page);
    expect(await position(page)).toBe(ziel);
  }
});

test("Die Navigation bleibt, wohin sie während des Neuladens gerollt ist, auch auf der nächsten Seite", async ({ page }) => {
  await gehe(page, NUMMERN);
  const menue = page.locator("#hauptmenue");
  await rolle(page, 10, "#hauptmenue");
  await neuLaden(
    page,
    () => invalidate(page),
    () => rolle(page, 120, "#hauptmenue"),
  );
  await bilder(page);
  const gerollt = () => menue.evaluate((element) => element.scrollTop);
  expect(await gerollt()).toBe(120);

  // Der Link steht schon im Bild: Der Klick rollt die Navigation nicht noch einmal
  const link = hauptnavigation(page).getByRole("link", { name: "Kontakte", exact: true });
  await expect(link).toBeInViewport({ ratio: 1 });
  await link.click();
  await expect(page.getByRole("heading", { name: "Kontakte", level: 1 })).toBeVisible();
  await warteAufSeite(page);
  await bilder(page);
  expect(await gerollt()).toBe(120);
});

test("Eine neue Seite beginnt oben, Zurück und Vor stellen beide Positionen wieder her", async ({ page }) => {
  await gehe(page, NUMMERN);
  await rolle(page, 700);
  await hauptnavigation(page).getByRole("link", { name: "Bank", exact: true }).click();
  const bank = page.getByRole("heading", { name: "Bank", level: 1 });
  await expect(bank).toBeVisible();
  await warteAufSeite(page);
  await bilder(page);
  expect(await position(page)).toBe(0);
  await rolle(page, 100);

  await page.goBack();
  await expect(page.getByRole("heading", { name: "Kundennummern" })).toBeVisible();
  await expect.poll(() => position(page)).toBe(700);
  await page.goForward();
  await expect(bank).toBeVisible();
  await expect.poll(() => position(page)).toBe(100);
});

test("Neu geladen im Browser steht die Seite an derselben Stelle", async ({ page }) => {
  await gehe(page, NUMMERN);
  await rolle(page, 700);
  await page.reload();
  await warteAufSeite(page);
  await expect.poll(() => position(page)).toBe(700);
});

test("Eine Auswahl mit `resetScroll: false` lässt die Seite stehen", async ({ page }) => {
  await gehe(page, "/auswertungen/liquiditaet?horizont=6m");
  await rolle(page, 200);
  await page.getByLabel("Horizont").selectOption("12m");
  await expect(page).toHaveURL(/horizont=12m/);
  await warteAufSeite(page);
  await bilder(page);
  expect(await position(page)).toBe(200);
});
