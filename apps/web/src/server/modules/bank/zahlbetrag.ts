import { formatEuro, type Cents } from "@haben/core";

/** Was von einem offenen Beleg zu überweisen ist, und warum es vom offenen Betrag abweicht */
export interface Zahlbetrag {
  /** Zu überweisen: der offene Betrag, höchstens der Zahlbetrag der E-Rechnung (BT-115); 0, wenn sie nichts mehr fordert */
  zahlbetrag: Cents;
  /** Die E-Rechnung fordert weniger, als hier offen ist */
  zahlbetragHinweis: string | null;
  /** Die E-Rechnung fordert nichts mehr: keine Überweisung */
  zahlbetragProblem: string | null;
}

/**
 * Eine E-Rechnung nennt neben dem Gesamtbetrag (BT-112) den Zahlbetrag (BT-115), gemindert um schon Gezahltes (BT-113)
 * und gerundet (BT-114), EN 16931 BR-CO-16. Offen ist der Beleg mit dem Gesamtbetrag, bis der Bankabgleich die Anzahlung
 * zuordnet. Vorher wäre der offene Betrag zu viel, danach ist er der kleinere: Es gilt immer der kleinere von beiden.
 */
export function zahlbetragVon(open: Cents, duePayable: Cents | null): Zahlbetrag {
  if (duePayable === null || duePayable >= open) return { zahlbetrag: open, zahlbetragHinweis: null, zahlbetragProblem: null };
  if (duePayable <= 0) {
    const zahlbetragProblem = "Laut E-Rechnung ist nichts mehr zu zahlen: die geleistete Zahlung im Bankabgleich zuordnen";
    return { zahlbetrag: 0, zahlbetragHinweis: null, zahlbetragProblem };
  }
  const zahlbetragHinweis = `Laut E-Rechnung sind nur noch ${formatEuro(duePayable)} zu zahlen, offen sind hier ${formatEuro(open)}. Eine schon geleistete Anzahlung im Bankabgleich zuordnen`;
  return { zahlbetrag: duePayable, zahlbetragHinweis, zahlbetragProblem: null };
}
