import { STANDARD_HORIZONT, unterschreitung, unterschreitungText, type Unterschreitung } from "@haben/core";
import { loadCompany } from "../stammdaten/index.ts";
import { liquiditaetsvorschau, type LiquiditaetsBericht } from "./vorschau.ts";

/*
 * Warnung vor dem Mindestbestand (#1381) für das MCP-Werkzeug liquiditaet im gewählten Horizont, für Übersicht und Fristen-Mail
 * aus derselben Vorschau wie die Seite ohne Auswahl (STANDARD_HORIZONT, überfällige Forderungen eingerechnet), damit der Link
 * dorthin denselben Tag zeigt.
 */

/**
 * Erster Tag im Horizont des Berichts unter dem Mindestbestand, wie der Hinweis der Seite; null ohne Mindestbestand, ohne
 * bekannten Kontostand (die Vorschau startete bei 0 €, die Seite nennt das fehlende Konto) oder wenn der Stand darüber bleibt
 */
export function berichtUnterschreitung({ vorschau, konten, mindestbestand }: Pick<LiquiditaetsBericht, "vorschau" | "konten" | "mindestbestand">) {
  return mindestbestand !== null && konten.bekannt ? unterschreitung(vorschau, mindestbestand) : null;
}

/** Wie `berichtUnterschreitung` in den nächsten 13 Wochen; ohne Mindestbestand rechnet sie die Vorschau gar nicht erst */
export async function mindestbestandWarnung(heute: string): Promise<Unterschreitung | null> {
  if ((await loadCompany()).mindestbestand === null) return null;
  return berichtUnterschreitung(await liquiditaetsvorschau(heute, STANDARD_HORIZONT));
}

/** Zeile für die Fristen-Mail mit dem Pfad der Liquiditätsvorschau; null ohne Warnung */
export async function mindestbestandHinweis(heute: string): Promise<{ text: string; link: string } | null> {
  const w = await mindestbestandWarnung(heute);
  if (!w) return null;
  const { titel, detail } = unterschreitungText(w);
  return { text: `${titel}. ${detail}`, link: "/auswertungen/liquiditaet" };
}
