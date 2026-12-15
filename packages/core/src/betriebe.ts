import { isEinzelunternehmen, type Rechtsform } from "./rechtsform.ts";

/*
 * Mehrere Betriebe eines Einzelunternehmers (#484): Ein Betrieb ist eine Eigenschaft der KOST1-Kostenstelle, deren Kennung
 * die Buchungszeile trägt. Mehrere Betriebe kann nur eine natürliche Person unterhalten, im Gegensatz zu Personen- und
 * Kapitalgesellschaften (BFH, X R 8/23); Haben bietet sie deshalb nur Einzelunternehmen und e.K. an. Einer der
 * Betriebe ist der Rückfall für Zeilen ohne KOST1. Umsatzsteuer, Vorsteuer und Anlage EÜR je Betrieb folgen in späteren Stufen.
 */

export const EINKUNFTSARTEN = { gewerbe: "Gewerbebetrieb", selbstaendig: "Selbständige Arbeit" } as const;
export type Einkunftsart = keyof typeof EINKUNFTSARTEN;
export const EINKUNFTSART_KEYS = Object.keys(EINKUNFTSARTEN) as [Einkunftsart, ...Einkunftsart[]];

/** Name des ersten Betriebs, wenn die Firmendaten keine Tätigkeit nennen */
export const HAUPTBETRIEB_NAME = "Hauptbetrieb";

/** Hinweis beim Anlegen eines weiteren Betriebs; ob es zwei Betriebe sind, entscheidet Haben nicht (BFH X R 8/23) */
export const BETRIEBE_HINWEIS =
  "Gemeinsame Kasse, gemeinsame Aufzeichnungen oder gemeinsame Bankkonten sprechen für einen einzigen Betrieb. Ob zwei Betriebe vorliegen, klärst du mit der Steuerberatung.";

/** Betriebe gibt es nur im Einzelunternehmen und e.K., die sie in den Einstellungen einschalten */
export function betriebeAktiv(firma: { rechtsform: Rechtsform; mehrereBetriebe: boolean }): boolean {
  return firma.mehrereBetriebe && isEinzelunternehmen(firma.rechtsform);
}

/** Name des ersten Betriebs aus der Tätigkeit der Firmendaten */
export function ersterBetriebName(taetigkeit: string): string {
  return taetigkeit.trim().slice(0, 80) || HAUPTBETRIEB_NAME;
}

/** Gruppe im Bericht: ein Betrieb (seine id), KOST1 ohne Betrieb (Altbestand) oder Zeilen ohne KOST1 */
export type BetriebeGruppe = string;
export const GRUPPE_OHNE_BETRIEB = "ohneBetrieb";
export const GRUPPE_OHNE_KOST1 = "ohneKost1";

/** Gruppe einer KOST1-Kennung: Betrieb der Kostenstelle, Kennung ohne Betrieb oder keine Kennung */
export function betriebeGruppe(code: string | null, betriebJeKennung: ReadonlyMap<string, string>): BetriebeGruppe {
  if (code === null) return GRUPPE_OHNE_KOST1;
  return betriebJeKennung.get(code) ?? GRUPPE_OHNE_BETRIEB;
}
