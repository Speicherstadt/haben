import type { Locator } from "@playwright/test";
import { currentYear } from "./daten.ts";

/**
 * Einen Monat (JJJJ-MM) in der Monatsauswahl (components/MonthPicker.tsx) wählen. Ohne Wahl öffnet sie im laufenden Jahr,
 * der Monat kann davor liegen: Bis zum 19. Februar gilt das auch für YEAR aus daten.ts.
 */
export async function monatWaehlen(feld: Locator, monat: string): Promise<void> {
  await feld.click();
  const wahl = feld.page().getByRole("dialog", { name: "Monat wählen" });
  const name = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${monat}-01T00:00:00Z`));
  for (let jahr = currentYear(); jahr > Number(monat.slice(0, 4)); jahr--) await wahl.getByRole("button", { name: "Vorheriges Jahr" }).click();
  await wahl.getByRole("button", { name }).click();
}
