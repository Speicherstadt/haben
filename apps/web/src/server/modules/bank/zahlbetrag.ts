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

/** Gelesen werden nur BT-112 und BT-115. Unter 1,00 € Unterschied bleibt offen, ob gezahlt oder gerundet wurde */
const RUNDUNG_UNTER: Cents = 100;

/**
 * Eine E-Rechnung nennt neben dem Gesamtbetrag (BT-112) den Zahlbetrag (BT-115), gemindert um schon Gezahltes (BT-113)
 * und gerundet (BT-114), EN 16931 BR-CO-16. Offen ist der Beleg mit dem Gesamtbetrag, bis der Bankabgleich die Anzahlung
 * zuordnet. Vorher wäre der offene Betrag zu viel, danach ist er der kleinere: Es gilt immer der kleinere von beiden.
 */
export function zahlbetragVon(open: Cents, rechnung: RechnungsBetraege | null): Zahlbetrag {
  if (rechnung === null || rechnung.duePayable >= open) return { zahlbetrag: open, aufstellung: null, zahlbetragProblem: null };
  const { gross: gesamt, duePayable: rest } = rechnung;
  if (rest <= 0) {
    const zahlbetragProblem = "Laut E-Rechnung ist nichts mehr zu zahlen: die geleistete Zahlung im Bankabgleich zuordnen";
    return { zahlbetrag: 0, aufstellung: null, zahlbetragProblem };
  }
  const gezahlt = gesamt - rest;
  return { zahlbetrag: rest, aufstellung: { gesamt, gezahlt: gezahlt < RUNDUNG_UNTER ? null : gezahlt, rest }, zahlbetragProblem: null };
}
