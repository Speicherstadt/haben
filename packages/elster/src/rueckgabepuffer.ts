import { findDeep, int, type Node, text, xmlLesen } from "./xml-lesen.ts";

/**
 * Der Rückgabepuffer von ERiC (EricBearbeiteVorgang.xsd, Dokumentation/API-Rueckgabe-Schemata im ERiC-Paket). Verletzen
 * die Daten eine Prüfregel (ERIC_GLOBAL_PRUEF_FEHLER, 610001002), steht hier je Verstoß eine FehlerRegelpruefung mit Text;
 * der Text zum Rückgabecode sagt dann nur, dass man in den Puffer sehen soll (ERiC-Entwicklerhandbuch, Kap. 10.1.3).
 */

interface Meldung {
  text: string;
  /** Feldidentifikator: voller Pfad mit Nummern, bei Datenarten ohne Kontexte wie der Zusammenfassenden Meldung nur der Name */
  feld: string;
  /** Der wievielte Eintrag des Felds; ERiC nennt auch bei Feldern ohne Wiederholung 1 */
  eintrag: number;
  /** Zeile im amtlichen Vordruck, z. B. „12a“; leer, wenn ERiC keine nennt */
  zeile: string;
}

function meldungen(responseXml: string, mitHinweisen: boolean): Meldung[] {
  const puffer = xmlLesen(responseXml);
  const eintraege = mitHinweisen ? [...findDeep(puffer, "FehlerRegelpruefung"), ...findDeep(puffer, "Hinweis")] : findDeep(puffer, "FehlerRegelpruefung");
  return eintraege
    .map((m) => ({
      text: text(m.Text).replace(/\s+/g, " "),
      feld: text(m.Feldidentifikator),
      eintrag: int(m.Mehrfachzeilenindex),
      zeile: text(m.VordruckZeilennummer),
    }))
    .filter((m) => m.text !== "");
}

/** Texte aller Meldungen aus dem Rückgabepuffer, wie ERiC sie schreibt, ohne Doppelte */
export const ericMeldungen = (responseXml: string): string[] => [...new Set(meldungen(responseXml, true).map((m) => m.text))];

const istPfad = (feld: string): boolean => feld.startsWith("/");

const abschnitte = (pfad: string) =>
  pfad
    .slice(1)
    .split("/")
    .map((abschnitt) => ({ name: abschnitt.replace(/\[\d+\]$/, ""), nummer: Number(/\[(\d+)\]$/.exec(abschnitt)?.[1] ?? 1) }));

/**
 * Die Abschnitte eines Pfads, die das gesendete XML wiederholt, mit ihrer Nummer: `/Elster[1]/…/Einzel[2]/Kz81[1]` gibt
 * „Einzel 2“. ERiC schreibt auch bei einmaligen Abschnitten [1]; 0 heißt, dass es die Nummer nicht bestimmen kann.
 */
function wiederholte(pfad: string, gesendet: Node): string[] {
  return abschnitte(pfad).reduce<{ knoten: Node | undefined; orte: string[] }>(
    ({ knoten, orte }, { name, nummer }) => {
      const gleiche = knoten?.[name.replace(/^.*:/, "")];
      const wiederholt = nummer > 1 || (nummer === 1 && Array.isArray(gleiche));
      return { knoten: [gleiche].flat()[nummer - 1] as Node | undefined, orte: wiederholt ? [...orte, `${name} ${nummer}`] : orte };
    },
    { knoten: gesendet, orte: [] },
  ).orte;
}

/**
 * Ein Platzhalter von ERiC in Worten: vom Pfad bleiben der Name des Felds und die wiederholten Abschnitte, vom
 * Feldschlüssel (Name/lfdNr.Zeile@USB, Jahresdokumentation, Parameter für Fehlertexte) der Name. Eingesetzte Werte wie
 * eine USt-IdNr. bleiben.
 */
function platzhalter(inhalt: string, gesendet: Node): string {
  const orte = istPfad(inhalt) ? wiederholte(inhalt, gesendet) : [];
  const name = istPfad(inhalt) ? abschnitte(inhalt).at(-1)!.name : inhalt.replace(/^([A-Za-z]\w*)\/\d+\.\d+(@\w*)?$/, "$1");
  return `${name.replace(/^Kz(?=\d)/, "Kz ")}${orte.length > 0 ? ` (${orte.join(", ")})` : ""}`;
}

/** ERiC setzt Felder und Werte zwischen Dollarzeichen, meist noch in einfache Anführungszeichen */
function inWorten(meldung: Meldung, gesendet: Node): string {
  const satz = meldung.text
    .replace(/'\$([^$]*)\$'/g, (_, inhalt: string) => `„${platzhalter(inhalt, gesendet)}“`)
    .replace(/\$([^$]*)\$/g, (_, inhalt: string) => platzhalter(inhalt, gesendet));
  const ort = [
    // Viele Regeltexte nennen kein Feld; welcher Abschnitt gemeint ist, steht dann nur im Feldidentifikator
    ...(istPfad(meldung.feld) && !meldung.text.includes("$/") ? wiederholte(meldung.feld, gesendet) : []),
    ...(!istPfad(meldung.feld) && meldung.eintrag > 1 ? [`Eintrag ${meldung.eintrag}`] : []),
    ...(meldung.zeile ? [`Zeile ${meldung.zeile} im Vordruck`] : []),
  ];
  return ort.length > 0 ? `${satz} (${ort.join(", ")})` : satz;
}

/**
 * Die Gründe aus dem Rückgabepuffer, je Zeile einer, statt des allgemeinen Texts zum Rückgabecode; nennt ERiC keinen,
 * bleibt `message`. `gesendetesXml` sagt, welche Abschnitte sich wiederholen.
 */
export function mitPruefgrund(message: string, responseXml: string, gesendetesXml: string): string {
  const gefunden = meldungen(responseXml, false);
  if (gefunden.length === 0) return message;
  const gesendet = xmlLesen(gesendetesXml);
  return [...new Set(gefunden.map((m) => inWorten(m, gesendet)))].join("\n");
}
