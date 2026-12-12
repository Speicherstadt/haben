import { expect, type Locator, type Page } from "@playwright/test";

/*
 * Der Rechnungs- und Angebotseditor (#2457, #355): Oben stehen Kunde, Datum und Leistungszeitraum, darunter die Positionen
 * mit Summen und Gesamtrabatt. Was eine Vorgabe hat, steht in einer Karte unter den Positionen eingeklappt:
 * - „Zahlung“: Zahlungsziel, Zahlungsart, Zahlungskonto und Skonto; im Angebot nur mit mehreren Bankverbindungen (Zahlungskonto)
 * - „Steuer und Währung“ (Angebot: „Steuer“): Umsatzsteuer, Befreiung, Währung und Kurs, Aufbewahrungshinweis, § 35a EStG
 * - „Bestellung und Lieferung“: Bestell-, Auftrags- und Lieferscheinnummer, Lieferanschrift
 * - „Rechnungsart, E-Rechnung und Sprache“ (Angebot: „Sprache“): Rechnungsart, E-Rechnungsformat, Anhänge in die E-Rechnung, Sprache
 * In derselben Karte (Accordion) zuletzt „Zahlungsplan“ (Angebot) und „Anhänge“ (gespeicherter Entwurf).
 */

/**
 * Klappt einen eingeklappten Abschnitt des Rechnungs- und Angebotseditors auf, wenn er zu ist („Zahlung“, „Steuer und Währung“,
 * „Bestellung und Lieferung“, „Rechnungsart, E-Rechnung und Sprache“, im Angebot „Steuer“ und „Sprache“, dazu „Zahlungsplan“ und „Anhänge“),
 * und gibt den Bereich zurück, erst wenn er ganz aufgeklappt ist (`aufgeklappt`)
 */
export async function editorAbschnittOeffnen(page: Page, name: string): Promise<Locator> {
  const bereich = page.getByRole("region", { name, exact: true });
  const details = bereich.locator(":scope > details");
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await details.locator(":scope > summary").click();
    await expect(details).toHaveJSProperty("open", true);
    await aufgeklappt(details);
  }
  return bereich;
}

/**
 * Wartet, bis der Inhalt eines `<details>` fertig aufgeklappt ist. Er wächst 0,2 s lang (`::details-content` in styles.css,
 * `.form-section-zu`) und schneidet bis dahin unten ab. Die Felder darin stehen dabei schon an ihrem Platz: Playwright hält
 * sie für sichtbar und ruhig, ein Klick auf die Mitte eines noch abgeschnittenen Felds träfe den Abschnitt darunter. Fertig
 * ist der Übergang, wenn `overflow-y` nicht mehr `clip` ist. Ein Browser ohne `::details-content` meldet `visible` oder gar
 * nichts und wartet nicht.
 */
async function aufgeklappt(details: Locator): Promise<void> {
  await expect.poll(() => details.evaluate((el) => getComputedStyle(el, "::details-content").overflowY)).not.toBe("clip");
}

/** Die Zeile eines eingeklappten Abschnitts mit Überschrift und Kurztext des Gesetzten, etwa „Überweisung, 14 Tage, fällig …“ */
export const editorAbschnittKopf = (page: Page, name: string): Locator => page.getByRole("region", { name, exact: true }).locator(":scope > details > summary");

/** Netto- oder Bruttopreise über den Schalter „Preise der Positionen“ im Kopf der Positionen (nur, wenn Umsatzsteuer ausgewiesen wird) */
export async function preiseWaehlen(page: Page, preise: "Netto" | "Brutto"): Promise<void> {
  const knopf = page.getByRole("group", { name: "Preise der Positionen" }).getByRole("button", { name: preise, exact: true });
  await knopf.click();
  await expect(knopf).toHaveAttribute("aria-pressed", "true");
}

/** Das Feld des Gesamtrabatts in den Summen unter den Positionen; es steht erst nach „Gesamtrabatt hinzufügen“ oder mit Wert */
export const gesamtrabattFeld = (page: Page): Locator => page.getByLabel("Gesamtrabatt, Prozent oder Betrag", { exact: true });

/** Gesamtrabatt eintragen; fehlt die Zeile in den Summen noch, legt „Gesamtrabatt hinzufügen“ sie an */
export async function gesamtrabattEintragen(page: Page, text: string): Promise<void> {
  const feld = gesamtrabattFeld(page);
  if ((await feld.count()) === 0) await page.getByRole("button", { name: "Gesamtrabatt hinzufügen", exact: true }).click();
  await feld.fill(text);
}

/**
 * Kopftext über den Positionen oder Fußtext unter den Summen. Ohne Text steht nur „Kopftext hinzufügen“ bzw. „Fußtext
 * hinzufügen“ da; der Knopf legt das Feld an. Gibt das Feld zurück
 */
export async function belegTextFeld(page: Page, art: "Kopftext" | "Fußtext"): Promise<Locator> {
  const feld = page.getByLabel(art === "Kopftext" ? "Kopftext über den Positionen" : "Fußtext unter den Summen", { exact: true });
  if ((await feld.count()) === 0) await page.getByRole("button", { name: `${art} hinzufügen`, exact: true }).click();
  await expect(feld).toBeVisible();
  return feld;
}
