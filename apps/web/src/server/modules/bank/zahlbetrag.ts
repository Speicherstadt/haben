import type { Cents } from "@haben/core";

/** Beträge der E-Rechnung zum Anzeigen: Gesamtbetrag, bereits gezahlt, Restbetrag */
export interface Zahlungsaufstellung {
  gesamt: Cents;
  /** null, wenn der Unterschied so klein ist, dass er auch eine Rundung (BT-114) sein kann */
  gezahlt: Cents | null;
  rest: Cents;
}

/** Was von einem offenen Beleg zu überweisen ist, und warum es vom offenen Betrag abweicht */
export interface Zahlbetrag {
  /** Zu überweisen: der offene Betrag, höchstens der Zahlbetrag der E-Rechnung (BT-115); 0, wenn sie nichts mehr fordert */
  zahlbetrag: Cents;
  /** Die E-Rechnung fordert weniger, als hier offen ist */
  aufstellung: Zahlungsaufstellung | null;
  /** Die E-Rechnung fordert nichts mehr: keine Überweisung */
  zahlbetragProblem: string | null;
}

/** Gesamtbetrag (BT-112) und Zahlbetrag (BT-115) einer E-Rechnung */
export interface RechnungsBetraege {
  gross: Cents;
  duePayable: Cents;
}

/** Was dem Beleg im Bankabgleich schon zugeordnet ist, positiv */
export interface Zugeordnet {
  summe: Cents;
  /** Die einzelnen Zuordnungen; eine aufgehobene steht mit ihrer Gegenzeile darin */
  einzeln: readonly Cents[];
}

/** Gelesen werden nur BT-112 und BT-115. Unter 1,00 € Unterschied bleibt offen, ob gezahlt oder gerundet wurde */
const RUNDUNG_UNTER: Cents = 100;

/**
 * Eine E-Rechnung nennt neben dem Gesamtbetrag (BT-112) den Zahlbetrag (BT-115), gemindert um schon Gezahltes (BT-113)
 * und gerundet (BT-114), EN 16931 BR-CO-16. Offen ist der Beleg mit dem Gesamtbetrag, bis der Bankabgleich die Anzahlung
 * zuordnet. Vorher wäre der offene Betrag zu viel, danach ist er der kleinere: Es gilt immer der kleinere von beiden.
 * Solange keine Zuordnung die Anzahlung ist, zählt Zugeordnetes auf den Zahlbetrag: Sonst stünde nach dessen Zahlung die
 * Anzahlung noch einmal zum Überweisen da. Im Zweifel ist das zu wenig statt zu viel.
 */
export function zahlbetragVon(open: Cents, rechnung: RechnungsBetraege | null, zugeordnet: Zugeordnet): Zahlbetrag {
  const ohneAbzug = { zahlbetrag: open, aufstellung: null, zahlbetragProblem: null };
  if (rechnung === null) return ohneAbzug;
  const anzahlung = rechnung.gross - rechnung.duePayable;
  const rest = rechnung.duePayable - (istZugeordnet(anzahlung, zugeordnet) ? 0 : zugeordnet.summe);
  if (rest >= open) return ohneAbzug;
  if (rest <= 0) {
    const zahlbetragProblem =
      rechnung.duePayable <= 0
        ? "Laut E-Rechnung ist nichts mehr zu zahlen: die geleistete Zahlung im Bankabgleich zuordnen"
        : "Der Restbetrag der E-Rechnung ist schon bezahlt: die Anzahlung im Bankabgleich zuordnen";
    return { zahlbetrag: 0, aufstellung: null, zahlbetragProblem };
  }
  const gezahlt = rechnung.gross - rest;
  return { zahlbetrag: rest, aufstellung: { gesamt: rechnung.gross, gezahlt: gezahlt < RUNDUNG_UNTER ? null : gezahlt, rest }, zahlbetragProblem: null };
}

/** Eine Zuordnung oder alle zusammen ergeben genau die Anzahlung */
function istZugeordnet(anzahlung: Cents, { summe, einzeln }: Zugeordnet): boolean {
  if (anzahlung < RUNDUNG_UNTER) return false;
  const passende = einzeln.filter((betrag) => Math.abs(betrag) === anzahlung).reduce((sum, betrag) => sum + betrag, 0);
  return summe === anzahlung || passende > 0;
}
