import { asNodes, findDeep, int, type Node, text, xmlLesen } from "./xml-lesen.ts";

/**
 * Der Rückgabepuffer von ERiC (EricBearbeiteVorgang.xsd, Dokumentation/API-Rueckgabe-Schemata im ERiC-Paket). Verletzen
 * die Daten eine Prüfregel (ERIC_GLOBAL_PRUEF_FEHLER, 610001002), steht hier je Verstoß eine FehlerRegelpruefung mit Text;
 * der Text zum Rückgabecode sagt dann nur, dass man in den Puffer sehen soll (ERiC-Entwicklerhandbuch, Kap. 10.1.3).
 */

interface Meldung {
  text: string;
  /** Der wievielte Eintrag des Felds, bei Datenarten ohne Kontexte wie der Zusammenfassenden Meldung; sonst 0 */
  eintrag: number;
  /** Zeile im amtlichen Vordruck, z. B. „12a“; leer, wenn ERiC keine nennt */
  zeile: string;
}

function meldungen(responseXml: string): Meldung[] {
  const puffer = xmlLesen(responseXml);
  return [...findDeep(puffer, "FehlerRegelpruefung"), ...findDeep(puffer, "Hinweis")]
    .map((m) => ({ text: text(m.Text).replace(/\s+/g, " "), eintrag: int(m.Mehrfachzeilenindex), zeile: text(m.VordruckZeilennummer) }))
    .filter((m) => m.text !== "");
}

/** Texte aller Meldungen aus dem Rückgabepuffer, wie ERiC sie schreibt, ohne Doppelte */
export const ericMeldungen = (responseXml: string): string[] => [...new Set(meldungen(responseXml).map((m) => m.text))];

const feldname = (name: string): string => name.replace(/^Kz(?=\d)/, "Kz ");

/**
 * Ein Platzhalter von ERiC in Worten: Felder nennt es mit vollem Pfad, `/Elster[1]/…/Einzel[2]/Kz81[1]` wird zu
 * „Kz 81 (Einzel 2)“. Die Nummer steht nur dabei, wo das gesendete XML den Abschnitt wiederholt; 0 heißt, dass ERiC sie
 * nicht bestimmen kann. Eingesetzte Werte wie eine USt-IdNr. bleiben.
 */
function platzhalter(inhalt: string, gesendet: Node): string {
  if (!inhalt.startsWith("/")) return feldname(inhalt);
  const pfad = inhalt
    .slice(1)
    .split("/")
    .map((abschnitt) => ({ name: abschnitt.replace(/\[\d+\]$/, ""), nummer: Number(/\[(\d+)\]$/.exec(abschnitt)?.[1] ?? 1) }));
  const { orte } = pfad.reduce<{ knoten: Node | undefined; orte: string[] }>(
    ({ knoten, orte }, { name, nummer }) => {
      const gleiche = knoten?.[name.replace(/^.*:/, "")];
      const wiederholt = nummer > 1 || (nummer === 1 && Array.isArray(gleiche));
      return { knoten: asNodes(gleiche)[nummer - 1], orte: wiederholt ? [...orte, `${name} ${nummer}`] : orte };
    },
    { knoten: gesendet, orte: [] },
  );
  return `${feldname(pfad.at(-1)!.name)}${orte.length > 0 ? ` (${orte.join(", ")})` : ""}`;
}

/** ERiC setzt Felder und Werte zwischen Dollarzeichen, meist noch in einfache Anführungszeichen */
function inWorten(meldung: Meldung, gesendet: Node): string {
  const satz = meldung.text
    .replace(/'\$([^$]*)\$'/g, (_, inhalt: string) => `„${platzhalter(inhalt, gesendet)}“`)
    .replace(/\$([^$]*)\$/g, (_, inhalt: string) => platzhalter(inhalt, gesendet));
  const ort = [...(meldung.eintrag > 1 ? [`Eintrag ${meldung.eintrag}`] : []), ...(meldung.zeile ? [`Zeile ${meldung.zeile} im Vordruck`] : [])];
  return ort.length > 0 ? `${satz} (${ort.join(", ")})` : satz;
}

/**
 * Die Gründe aus dem Rückgabepuffer statt des allgemeinen Texts zum Rückgabecode; nennt ERiC keinen, bleibt `message`.
 * `gesendetesXml` sagt, welche Abschnitte sich wiederholen.
 */
export function mitPruefgrund(message: string, responseXml: string, gesendetesXml: string): string {
  const gefunden = meldungen(responseXml);
  if (gefunden.length === 0) return message;
  const gesendet = xmlLesen(gesendetesXml);
  return [...new Set(gefunden.map((m) => inWorten(m, gesendet)))].join(" ");
}
