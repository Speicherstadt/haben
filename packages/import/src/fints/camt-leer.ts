import { XMLParser, XMLValidator } from "fast-xml-parser";

/*
 * Ein Konto ohne Umsätze und ohne Saldo, etwa ein Unterkonto mit 0 €, meldet die Bank in HICAZ als CAMT.052 ohne Bal und
 * ohne Ntry (Speicherstadt/haben#2629). lib-fints verlangt einen Saldo und wirft dafür "No balance information found in
 * CAMT report" (camtParser.ts, parseReport, 1.5.3); lesefehler.ts hält das als Lesefehler fest. Hier wird an den Rohdaten der
 * Bank geprüft, ob in der Antwort überhaupt etwas stand, das hätte verloren gehen können.
 *
 * Die XML kommt von der Bank: Entities werden nicht aufgelöst, es zählt nur, welche Knoten da sind; der Inhalt der Daten
 * (Konto, Beträge) gelangt nicht in Rückgabe oder Fehlertext.
 */

const parser = new XMLParser({ removeNSPrefix: true, parseTagValue: false, processEntities: false, htmlEntities: false });

type Knoten = Record<string, unknown>;

const istKnoten = (wert: unknown): wert is Knoten => typeof wert === "object" && wert !== null && !Array.isArray(wert);

/** Wie lib-fints (camtParser.ts, getReports): Document/BkToCstmrAcctRpt/Rpt, mit einem oder mehreren Rpt */
function berichte(xml: string): unknown[] | undefined {
  if (XMLValidator.validate(xml) !== true) return undefined;
  const wurzel = Object.entries(parser.parse(xml) as Knoten).find(([name]) => !name.startsWith("?"))?.[1];
  const bericht = istKnoten(wurzel) ? wurzel.BkToCstmrAcctRpt : undefined;
  if (!istKnoten(bericht)) return undefined;
  return [bericht.Rpt ?? []].flat();
}

/**
 * Ob alle CAMT-Nachrichten einer Antwort gültige Kontoberichte (camt.052, BkToCstmrAcctRpt) sind und kein Bericht
 * einen Saldo (Bal) oder eine Buchung (Ntry) enthält: Die Bank hat dann ein Konto ohne Umsätze gemeldet, es kann nichts
 * fehlen. Alles andere, auch eine leere Liste, eine ungültige XML und ein Bericht mit Buchung aber ohne Saldo, ist nicht leer.
 */
export function camtOhneSaldoUndUmsaetze(nachrichten: string[]): boolean {
  const leer = (xml: string) => {
    try {
      const alle = berichte(xml);
      if (!alle) return false;
      return alle.every((rpt) => !(istKnoten(rpt) && ("Bal" in rpt || "Ntry" in rpt)));
    } catch {
      // Der Parser lehnt Namen wie __proto__ und zu tiefe Verschachtelung ab: Dann liegt kein lesbarer leerer Bericht vor
      return false;
    }
  };
  return nachrichten.length > 0 && nachrichten.every(leer);
}
