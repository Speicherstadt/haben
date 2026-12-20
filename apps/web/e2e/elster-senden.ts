import { expect, type Locator, type Page } from "@playwright/test";
import { aufgeklappt } from "./warten.ts";

/** Klappt `abschnitt` auf, bis `ziel` zu sehen ist; nochmal, falls die Hydrierung einen frühen Klick verschluckt */
async function aufklappen(abschnitt: Locator, ziel: Locator): Promise<Locator> {
  await expect(async () => {
    if (!(await ziel.isVisible())) await abschnitt.locator(":scope > details > summary").click();
    await expect(ziel).toBeVisible({ timeout: 1_000 });
  }).toPass();
  // Sichtbar ist das Formular schon beim Aufgleiten; seine Knöpfe unten erst danach
  await aufgeklappt(abschnitt.locator(":scope > details"));
  return ziel;
}

/**
 * Die E2E-Läufe haben kein ERiC, die Sendekarte steht deshalb zugeklappt als „Über ERiC senden“ (#2114). Klappt den
 * Abschnitt in `bereich` auf und gibt das Formular mit dem Titel `titel` zurück.
 */
export function ericSenden(bereich: Page | Locator, titel: string): Promise<Locator> {
  // Genau der Abschnitt, in dem dieses Formular steht: Die Fristen der Voranmeldung sind selbst ein Abschnitt und tragen
  // die Dauerfristverlängerung mit ihrem eigenen „Über ERiC senden“
  const abschnitt = bereich.locator(`section.form-section-zu:has(> details > .form-section-inhalt > form[aria-label=${JSON.stringify(titel)}])`);
  return aufklappen(abschnitt, bereich.getByRole("form", { name: titel, exact: true }));
}

const ERKLAERUNG = {
  ust: "Umsatzsteuererklärung",
  euer: "Anlage EÜR",
  kst: "Körperschaftsteuererklärung",
  gewst: "Gewerbesteuererklärung",
} as const;
type Art = keyof typeof ERKLAERUNG;

/** Die Karte der Jahreserklärung mit dem Vermerk einer Abgabe außerhalb von Haben */
export const vermerkKarte = (page: Page, art: Art, jahr: number): Locator =>
  page.getByRole("region", { name: `Abgabe außerhalb von Haben: ${ERKLAERUNG[art]} ${jahr}`, exact: true });

/** Der Status einer Jahreserklärung als Knopf, etwa „2 Warnungen“, und das Popover mit den offenen Punkten */
export function offenePunkte(page: Page, name: string): { knopf: Locator; punkte: Locator } {
  const erklaerung = page.getByRole("region", { name, exact: true });
  return {
    knopf: erklaerung.getByRole("button", { name: /^\d+ (Warnung|Hinweis)/ }),
    punkte: erklaerung.getByRole("dialog", { name: `Offene Punkte: ${name}` }),
  };
}

/** Ein Punkt im Menü „Andere Wege der Abgabe“ neben „Für ELSTER kopieren“ (Umsatzsteuer und Anlage EÜR, ohne eigene Hersteller-ID) */
export async function andererWeg(page: Page, art: "ust" | "euer", punkt: string): Promise<Locator> {
  const erklaerung = page.getByRole("region", { name: ERKLAERUNG[art], exact: true });
  const ziel = erklaerung.getByRole("menuitem", { name: punkt });
  // Nochmal, falls die Hydrierung einen frühen Klick verschluckt
  await expect(async () => {
    if (!(await ziel.isVisible())) await erklaerung.getByRole("button", { name: "Andere Wege der Abgabe" }).click();
    await expect(ziel).toBeVisible({ timeout: 1_000 });
  }).toPass();
  return ziel;
}

/**
 * Öffnet auf der Jahreserklärung den Dialog zum Vermerken: bei Umsatzsteuer und Anlage EÜR über das Menü am Knopf, bei
 * Körperschaft- und Gewerbesteuer unter „Schon anders abgegeben?“ (#2174).
 */
export async function vermerkDialog(page: Page, art: Art, jahr: number): Promise<Locator> {
  if (art === "ust" || art === "euer") {
    await (await andererWeg(page, art, "Abgabe außerhalb von Haben vermerken")).click();
  } else {
    const karte = await aufklappen(page.locator(`section:has(> details > summary > #jahr-${art}-vermerk)`), vermerkKarte(page, art, jahr));
    await karte.getByRole("button", { name: "Abgabe vermerken" }).click();
  }
  const dialog = page.getByRole("dialog", { name: `${ERKLAERUNG[art]} ${jahr} als abgegeben vermerken` });
  await expect(dialog).toBeVisible();
  return dialog;
}
