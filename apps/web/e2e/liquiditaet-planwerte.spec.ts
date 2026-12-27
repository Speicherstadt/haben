import { addMonthsAnchored, MONTHS } from "@haben/core";
import { expect, type Page, test } from "@playwright/test";
import { currentDay, SESSION } from "./daten.ts";
import { axeVerstoesse } from "./einrichtung.ts";
import { HANDY } from "./kopfzeile.ts";
import { pickOption } from "./pick-option.ts";
import { planSperre } from "./plan-sperre.ts";
import { gehe, mitServerAufrufen } from "./warten.ts";

/*
 * Rest des Plans in der Liquiditätsvorschau (#3933): Plan anlegen, Steuersatz an den Umsatzerlösen wählen, den Rest im nächsten
 * Monat als „geschätzt“ sehen und zurück zum Plan, hell und dunkel, am Handy. Was vom Plan abgeht, rechnen
 * packages/core/src/liquiditaet-planwerte.test.ts und server/modules/liquiditaet/planwerte.test.ts.
 */

test.use({ storageState: SESSION });
planSperre(test, "allein");

/** Der nächste Monat liegt immer ganz in der Vorschau; sein Jahr lässt sich planen */
const MONAT = addMonthsAnchored(currentDay(), 1, 1);
const JAHR = Number(MONAT.slice(0, 4));
const POSTEN = `Umsatzerlöse, Rest aus dem Plan für ${MONTHS[Number(MONAT.slice(5, 7)) - 1]} ${JAHR}`;
const VORSCHAU = `/auswertungen/liquiditaet?horizont=6m&zeitraum=${MONAT}`;

async function planLoeschen(page: Page) {
  await gehe(page, `/auswertungen/planung?jahr=${JAHR}`);
  await page.getByRole("button", { name: "Plan löschen" }).click();
  await mitServerAufrufen(page, () => page.getByRole("dialog").getByRole("button", { name: "Plan löschen" }).click());
}

test("Liquidität: Der Rest des Plans steht als „geschätzt“ im Verlauf, mit dem Steuersatz aus der Planung", async ({ page }) => {
  // +1.000 %: So viel mehr als alles Offene, dass immer ein Rest bleibt
  await gehe(page, `/auswertungen/planung?jahr=${JAHR}&regler=100000&verteilung=gleichmaessig&zeile=erloese`);
  const satz = page.getByRole("combobox", { name: "Steuersatz Umsatzerlöse" });
  await expect(page.getByRole("region", { name: `Umsatzerlöse · ${JAHR}` })).toBeVisible();
  await expect(satz).toHaveCount(0);
  await mitServerAufrufen(page, () => page.getByRole("button", { name: "Plan anlegen" }).click());
  try {
    await expect(satz).toHaveText(/19/);
    const zeile = page.locator(".liq-posten").getByRole("row").filter({ hasText: POSTEN });
    const betrag = async () => {
      await gehe(page, VORSCHAU);
      await expect(zeile).toContainText("geschätzt");
      const text = await zeile.getByRole("cell").last().textContent();
      return Number(text!.replace(/[^\d,-]/g, "").replace(",", "."));
    };
    const mit19 = await betrag();
    await zeile.getByRole("link").click();
    await expect(page).toHaveURL(new RegExp(`/auswertungen/planung\\?jahr=${JAHR}$`));

    await gehe(page, `/auswertungen/planung?jahr=${JAHR}&zeile=erloese`);
    await mitServerAufrufen(page, () => pickOption(satz, "7 %"));
    await expect(page.getByRole("status").filter({ hasText: /^Umsatzerlöse: Steuersatz 7\s% gespeichert\.$/ })).toBeVisible();
    await expect(satz).toHaveText(/^7\s%/);
    expect((await betrag()) / mit19).toBeCloseTo(1.07 / 1.19, 3);

    await page.setViewportSize(HANDY);
    for (const modus of ["hell", "dunkel"]) {
      await page.evaluate((m) => localStorage.setItem("haben-modus", m), modus);
      for (const [adresse, element] of [
        [VORSCHAU, zeile],
        [`/auswertungen/planung?jahr=${JAHR}&zeile=erloese`, satz],
      ] as const) {
        await gehe(page, adresse);
        const box = (await element.boundingBox())!;
        expect(box.x, `${adresse} ${modus}`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${adresse} ${modus}`).toBeLessThanOrEqual(HANDY.width);
        expect(await axeVerstoesse(page)).toEqual([]);
      }
    }
  } finally {
    await planLoeschen(page);
  }
});
