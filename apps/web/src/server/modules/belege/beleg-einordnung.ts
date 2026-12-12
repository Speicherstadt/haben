import { z } from "zod";

/*
 * Beleg oder nicht (#2353, #3007). Eigene Datei, weil `extraction-schema.ts` an der Zeilengrenze steht: Die Felder hier
 * gehen als Teil desselben Schemas an das Modell, die Entscheidung daraus fällt in `belegEinordnung`.
 */

/**
 * Die Felder der Antwort, die über den Belegcharakter entscheiden. Eine Vertragsbestätigung nennt den ersten Abschlag
 * als künftige Forderung und trägt eine Vertrags- oder Kundennummer; beides ist keine Ausgabe und keine Rechnungsnummer.
 */
export const belegEinordnungSchema = {
  // Beilagen aus dem Postfach (#2353): AGB, Kataloge, Prüfprotokolle … Ältere Antworten ohne das Feld gelten als Beleg
  keinBeleg: z
    .boolean()
    .default(false)
    .describe(
      "true, wenn das Dokument gar kein Beleg über eine Ausgabe ist, etwa AGB, Angebot, Katalog, Prüfprotokoll oder eine Vertragsbestätigung; der Grund steht dann in hinweis",
    ),
  kuenftigeForderung: z
    .boolean()
    .default(false)
    .describe(
      "true, wenn der genannte Betrag erst künftig fällig wird (Abschlag, Rate, Vorschreibung, Vorauszahlung) und das Dokument keine Leistung abrechnet: Vertragsbestätigung, Willkommensschreiben, Abschlagsplan; sonst false",
    ),
  vertragsnummer: z
    .string()
    .nullable()
    .default(null)
    .describe("Vertrags-, Kunden-, Zähler- oder Geschäftsnummer, wenn der Beleg sie nennt; niemals die Rechnungsnummer, sonst null"),
};

/** Nur diese Angaben braucht die Entscheidung; ältere Antworten ohne die Felder gelten als Beleg */
type Angaben = {
  keinBeleg?: boolean;
  kuenftigeForderung?: boolean;
  vertragsnummer?: string | null;
  rechnungsnummer?: string | null;
};

/** Trennung weg: dieselbe Nummer wird auf dem Beleg in Gruppen gedruckt, mal mit Punkt, mal mit Bindestrich */
const nurZeichen = (nummer: string | null | undefined) => (nummer ?? "").replace(/[\s./·-]/g, "");

/**
 * Erst ab so vielen Stellen ist ein Präfix ein Merkmal (#3011, Weg B): Mit drei Ziffern beginnt fast jede Nummer, und
 * eine Präfix-Regel ohne diese Grenze spräche fremden Rechnungsnummern den Beleg ab. Gemessen an einem Anschreiben,
 * dessen Vertragsnummer neun Stellen hat.
 */
const MINDESTLAENGE_VERTRAGSNUMMER = 9;

/**
 * Beleg oder nicht, und welche Nummer als Rechnungsnummer bleibt (#3007). Eine künftige Forderung ohne abgerechnete
 * Leistung ist kein Beleg, solange das Dokument keine eigene Rechnungsnummer trägt; eine Abschlagsrechnung rechnet ab
 * und bleibt eine. Steht dieselbe Nummer als Rechnungs- und als Vertragsnummer in der Antwort, ist es die Vertrags-
 * oder Kundennummer und keine eigene Rechnungsnummer; sie fällt weg, sobald das Dokument kein Beleg ist — einem echten
 * Beleg die Nummer zu nehmen brächte die Dublettenwarnung zum Schweigen. Dasselbe gilt für die gedruckte Referenz eines
 * Anschreibens, die mit der Vertragsnummer beginnt und weitergeht: Auch sie ist keine Rechnungsnummer — aber nur bei
 * einer langen Vertragsnummer, sonst träfe die Ähnlichkeit fremde Nummern.
 */
export function belegEinordnung(extraction: Angaben): { keinBeleg: boolean; rechnungsnummer: string } {
  const rechnungsnummer = extraction.rechnungsnummer?.trim().slice(0, 100) ?? "";
  const vertragsnummer = nurZeichen(extraction.vertragsnummer);
  const zeichengleich = rechnungsnummer !== "" && vertragsnummer !== "" && nurZeichen(rechnungsnummer) === vertragsnummer;
  // Die gedruckte Referenz trägt Zusatzstellen hinter der Vertragsnummer; nur bei einer langen ist das ein Merkmal
  const mitPraefix = vertragsnummer.length >= MINDESTLAENGE_VERTRAGSNUMMER && nurZeichen(rechnungsnummer).startsWith(vertragsnummer);
  const vertragsnummerAlsRechnung = zeichengleich || mitPraefix;
  const ankuendigung = extraction.kuenftigeForderung === true && (rechnungsnummer === "" || vertragsnummerAlsRechnung);
  const keinBeleg = extraction.keinBeleg === true || ankuendigung;
  return {
    keinBeleg,
    rechnungsnummer: vertragsnummerAlsRechnung && keinBeleg ? "" : rechnungsnummer,
  };
}
