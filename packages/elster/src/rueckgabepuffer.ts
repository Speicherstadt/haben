import { entitaetenLesen } from "./xml-lesen.ts";

/**
 * Der Rückgabepuffer von ERiC (EricBearbeiteVorgang.xsd, Dokumentation/API-Rueckgabe-Schemata im ERiC-Paket). Verletzen
 * die Daten eine Prüfregel (ERIC_GLOBAL_PRUEF_FEHLER, 610001002), steht hier je Verstoß eine FehlerRegelpruefung mit Text;
 * der Text zum Rückgabecode sagt dann nur, dass man in den Puffer sehen soll (ERiC-Entwicklerhandbuch, Kap. 10.1.3).
 */

/** Texte aller Meldungen aus dem Rückgabepuffer, wie ERiC sie schreibt, ohne Doppelte */
export function ericMeldungen(responseXml: string): string[] {
  const texte = [...responseXml.matchAll(/<Text>([\s\S]*?)<\/Text>/g)].map((m) => entitaetenLesen(m[1]!).replace(/\s+/g, " ").trim());
  return [...new Set(texte.filter(Boolean))];
}

/**
 * Ein Platzhalter von ERiC in Worten: Felder nennt es mit vollem Pfad, `/Elster[1]/…/Meldezeile[3]/Kz81[1]` wird zu
 * „Kz 81 (Meldezeile 3)“. Die Nummer steht nur bei Wiederholungen dabei. Eingesetzte Werte wie eine USt-IdNr. bleiben.
 */
function platzhalter(inhalt: string): string {
  const abschnitte = inhalt.startsWith("/") ? inhalt.slice(1).split("/") : [inhalt];
  const teile = abschnitte.map((abschnitt) => {
    const [, name = abschnitt, nummer = "1"] = /^(.*)\[(\d+)\]$/.exec(abschnitt) ?? [];
    return { name, nummer: Number(nummer) };
  });
  const feld = teile.at(-1)!.name.replace(/^Kz(?=\d)/, "Kz ");
  const wiederholt = teile.filter((teil) => teil.nummer > 1).map((teil) => `${teil.name} ${teil.nummer}`);
  return wiederholt.length > 0 ? `${feld} (${wiederholt.join(", ")})` : feld;
}

/** ERiC setzt Felder und Werte zwischen Dollarzeichen, meist noch in einfache Anführungszeichen */
const inWorten = (text: string): string =>
  text.replace(/'\$([^$]+)\$'/g, (_, inhalt: string) => `„${platzhalter(inhalt)}“`).replace(/\$([^$]+)\$/g, (_, inhalt: string) => platzhalter(inhalt));

/** Die Gründe aus dem Rückgabepuffer statt des allgemeinen Texts zum Rückgabecode; nennt ERiC keinen, bleibt `message` */
export function mitPruefgrund(message: string, responseXml: string): string {
  const gruende = new Set(ericMeldungen(responseXml).map(inWorten));
  return gruende.size > 0 ? [...gruende].join(" ") : message;
}
