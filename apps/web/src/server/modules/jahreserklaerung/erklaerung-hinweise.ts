import { formatEuro, kalenderjahr } from "@haben/core";
import { ART_DES_BETRIEBS_MAX, ERSTES_ERKLAERUNGSJAHR } from "@haben/elster";
import type { Betrieb } from "../kostenstellen/index.ts";
import { companyIssuesWithField, type Company, type CompanyField } from "../stammdaten/index.ts";
import type { Issue } from "./typen.ts";

/**
 * Was in den Firmendaten fehlt, als ein Hinweis mit Link in die Firmendaten statt einer Zeile je Feld. `weitere`: Felder,
 * die nur diese Erklärung braucht (missingAnnualFields).
 */
export function companyDataIssues(company: Company, weitere: CompanyField[] = []): Issue[] {
  return companyIssuesWithField(company, weitere).map(({ text, feld }) => ({ tone: "fehler", text, link: "/einstellungen", bereich: "firma", feld }));
}

/** Was an einem Betrieb für die Anlage EÜR fehlt oder nicht passt: Einkunftsart und die Länge des Namens, mit Link in die Betriebe der Einstellungen (#484) */
export function betriebIssues(betrieb: Betrieb): Issue[] {
  const fehler = (text: string): Issue => ({ tone: "fehler", text, link: "/einstellungen", bereich: "konten" });
  return [
    ...(betrieb.einkunftsart ? [] : [fehler(`Die Einkunftsart von „${betrieb.name}“ fehlt; die Anlage EÜR braucht sie.`)]),
    // Der Name ist in der Anlage EÜR die Art des Betriebs (E6000017)
    ...([...betrieb.name.trim()].length > ART_DES_BETRIEBS_MAX
      ? [fehler(`Der Name von „${betrieb.name}“ ist in der Anlage EÜR die Art des Betriebs und hat dort höchstens ${ART_DES_BETRIEBS_MAX} Zeichen; kürze ihn.`)]
      : []),
  ];
}

export function yearIssues(year: number, today: string): Issue[] {
  if (year < ERSTES_ERKLAERUNGSJAHR) return [{ tone: "fehler", text: `Jahreserklärungen sendet Haben ab ${ERSTES_ERKLAERUNGSJAHR}.` }];
  // Erst nach dem Veranlagungszeitraum, dem Kalenderjahr, auch bei abweichendem Wirtschaftsjahr (#2880)
  if (year >= kalenderjahr(today)) return [{ tone: "fehler", text: "Die Erklärung lässt sich erst nach Ablauf des Jahres übermitteln.", laufend: true }];
  return [];
}

/**
 * Weicht die erklärte Schlusszeile vom Betrag des Vermerks ab, sagt die Seite das als Hinweis (#997). Gesperrt
 * wird nichts: Was beim Finanzamt liegt, steht im Übermittlungsprotokoll.
 */
export function abweichungHinweis(form: "ust" | "euer", zeilen: Record<string, number>, vermerk: { amount: number | null } | null): Issue[] {
  const erklaert = zeilen[form === "ust" ? "abschluss" : "gewinn"];
  if (erklaert === undefined || !vermerk || vermerk.amount === null || erklaert === vermerk.amount) return [];
  const zeile = form === "ust" ? "Abschlusszahlung" : "Gewinn";
  return [
    {
      tone: "hinweis",
      text: `Im Übermittlungsprotokoll steht eine ${zeile} von ${formatEuro(erklaert)}, der Vermerk nennt ${formatEuro(vermerk.amount)}.`,
    },
  ];
}
