import { type CamtBericht, camtBerichte } from "./camt-berichte.ts";

/*
 * CAMT.052 ohne Saldo (Bal): Vivid Business schickt solche Berichte (Speicherstadt/haben#2487), jedenfalls für ein leeres
 * Konto ohne Umsätze (#2629); eine Antwort mit Umsätzen darin liegt uns nicht vor. Erlaubt ist beides, in camt.052 ist der
 * Saldo optional (DK, Anlage 3 V26.11, Kap. 7, Tabelle „Salden“, und Kap. 7.2.5, Bal [0..n]). lib-fints verlangt trotzdem
 * einen und wirft "No balance information found in CAMT report" (1.7.0, src/camtParser.ts, parseReport). Liest es solche
 * Berichte einmal selbst, kann der Platzhalter weg.
 *
 * Haben gibt solchen Berichten einen Platzhalter, damit lib-fints sie liest. Heraus nimmt ihn camtAuszuege (camt-berichte.ts):
 * Der Kontostand bleibt so unbekannt.
 *
 * lib-fints ergänzt fehlende Angaben still: Betrag 0, Haben. Nennt die Bank einen gebuchten Saldo, meldet der
 * Kontostandsabgleich ab dem zweiten Abruf einen falschen Betrag; sonst, auch neben einem Anfangs- oder verfügbaren Saldo, fiele
 * er nie auf. Dort müssen die Angaben deshalb dastehen. Fehlertexte nennen nur den Namen des Felds.
 */

/** Erste Angabe, die einem Umsatz in einem Bericht ohne gebuchten Saldo fehlt, als Text für die Meldung */
export function camtMangel(alle: CamtBericht[]): string | undefined {
  return alle.flatMap((bericht, b) =>
    bericht.umsaetze.flatMap(({ mangel }, u) =>
      mangel && !bericht.endsaldo ? [`CAMT ohne gebuchten Saldo, Umsatz ${u + 1} in Bericht ${b + 1}: ${mangel} fehlt oder ist nicht lesbar`] : [],
    ),
  )[0];
}

/** XXX: keine Währung (ISO 4217) */
const PLATZHALTER = '<Bal><Amt Ccy="XXX">0</Amt></Bal>';

/**
 * Setzt in jeden Bericht ohne Saldo den Platzhalter, vor dessen Ende. Stehen mehr oder weniger </Rpt> in der Nachricht als Berichte,
 * etwa in einem Kommentar, bleibt sie unverändert: lib-fints lehnt sie dann ab.
 */
export function camtMitPlatzhalter(xml: string): string {
  const alle = camtBerichte([xml]) ?? [];
  const teile = xml.split(/(?=<\/(?:[\w.-]+:)?Rpt\s*>)/);
  if (teile.length !== alle.length + 1) return xml;
  return teile.map((teil, i) => (alle[i]?.saldo === false ? teil + PLATZHALTER : teil)).join("");
}
