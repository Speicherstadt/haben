import {
  type Allocation,
  flaecheMoeglich,
  flaechenSatz,
  flaechenTeile,
  flaecheZeileText,
  formatQuantity,
  type Millis,
  parseQuantity,
  prozentText,
} from "@haben/core";

/*
 * Fläche einer Position (#2721, #2812, docs/adr/positionen-allocation.md): Die Unterzeile trägt statt eines
 * Prozentsatzes zwei Flächen als Text, betrieblich und ganz. Den Satz daraus (flaechenSatz, betrieblich aufgerundet)
 * schreibt sie als Prozentsatz in die Unterzeile; die Entnahme rechnet dann wie jeder Prozentsatz (B2). Gespeichert
 * wird die Fläche an der Entnahme (`allocation`). Dieselben Helfer tragen die Zeile im Beleg und im Dauerbeleg.
 */

/** Die zwei Felder der Unterzeile „nach Fläche“: betriebliche und ganze Fläche in qm, wie eingegeben */
export interface FlaecheText {
  business: string;
  total: string;
}

export const LEERE_FLAECHE: FlaecheText = { business: "", total: "" };

/** Die Fläche in Tausendstel; null, solange ein Feld nicht lesbar ist */
export function flaecheLesen(f: FlaecheText): { business: Millis; total: Millis } | null {
  const business = parseQuantity(f.business);
  const total = parseQuantity(f.total);
  return business === null || total === null ? null : { business, total };
}

/** Fehler der Flächen; null, wenn sich daraus ein Privatanteil ergibt */
export function flaecheFehler(f: FlaecheText): string | null {
  const gelesen = flaecheLesen(f);
  if (!gelesen) return "Betriebliche und ganze Fläche müssen Zahlen sein.";
  if (gelesen.business <= 0) return "Betriebliche Fläche muss über 0 sein. Ist alles privat, gehört die Position in die Kategorie Privatentnahme.";
  if (gelesen.business >= gelesen.total)
    return "Betriebliche Fläche muss kleiner als die ganze sein. Ist alles betrieblich, gibt es keinen Privatanteil nach Fläche.";
  if (flaechenSatz(gelesen).privat <= 0) return "Aufgerundet ist die Fläche ganz betrieblich; es bleibt kein Privatanteil.";
  return null;
}

/** Fehler der Unterzeile nach Fläche an ihrer Position: erst die Kategorie, dann die Flächen */
export function flaecheZeileFehler(category: string, f: FlaecheText): string | null {
  if (!flaecheMoeglich(category)) return `${flaecheZeileText(category)}.`;
  return flaecheFehler(f);
}

/** Was eine Änderung der Flächen an der Unterzeile ändert: die Felder und der Prozentsatz daraus (leer, solange er fehlt) */
export function flaecheAendern(f: FlaecheText): { flaeche: FlaecheText; prozent: string } {
  const gelesen = flaecheFehler(f) ? null : flaecheLesen(f);
  return { flaeche: f, prozent: gelesen ? prozentText(flaechenSatz(gelesen).privat) : "" };
}

/** Fürs Speichern; null, solange die Flächen nicht gelten */
export function flaecheAlsAllocation(f: FlaecheText): Allocation | null {
  const gelesen = flaecheFehler(f) ? null : flaecheLesen(f);
  return gelesen ? { kind: "area", ...gelesen } : null;
}

/** Die Entnahme aus der Fläche, aus dem ganzen Betrag der Position (flaechenTeile, B2); null, solange etwas fehlt */
export function entnahmeAusFlaeche(netto: { net: number; tax: number } | undefined, f: FlaecheText): { net: number; tax: number } | null {
  const allocation = flaecheAlsAllocation(f);
  return allocation && netto ? (flaechenTeile(netto, allocation)?.private ?? null) : null;
}

/** Aus der gespeicherten Angabe; null bei einer anderen Art */
export function flaecheAusAllocation(a: Allocation | null | undefined): FlaecheText | null {
  if (a?.kind !== "area") return null;
  return { business: formatQuantity(a.business), total: formatQuantity(a.total) };
}
