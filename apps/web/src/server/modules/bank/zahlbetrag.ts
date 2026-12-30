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

/** Was am Beleg schon erledigt ist, positiv */
export interface Erledigt {
  /** Zuordnungen, Skonto und verrechnete Gutschriften */
  summe: Cents;
  zahlungen: readonly ZugeordneteZahlung[];
}

/** Was von einem Umsatz dem Beleg zugeordnet ist, positiv */
export interface ZugeordneteZahlung {
  betrag: Cents;
  /** Buchungstag vor dem Belegdatum */
  vorDerRechnung: boolean;
}

/** Gelesen werden nur BT-112 und BT-115. Unter 1,00 € Unterschied bleibt offen, ob gezahlt oder gerundet wurde */
const RUNDUNG_UNTER: Cents = 100;

/**
 * Eine E-Rechnung nennt neben dem Gesamtbetrag (BT-112) den Zahlbetrag (BT-115), gemindert um schon Gezahltes (BT-113)
 * und gerundet (BT-114), EN 16931 BR-CO-16. Offen ist der Beleg mit dem Gesamtbetrag, bis der Bankabgleich die Anzahlung
 * zuordnet. Vorher wäre der offene Betrag zu viel, danach ist er der kleinere: Es gilt immer der kleinere von beiden.
 * Alles andere Erledigte mindert den Zahlbetrag: Sonst stünde nach dessen Zahlung die Anzahlung noch einmal zum
 * Überweisen da. Im Zweifel ist das zu wenig statt zu viel.
 */
export function zahlbetragVon(open: Cents, rechnung: RechnungsBetraege | null, erledigt: Erledigt): Zahlbetrag {
  const ohneAbzug = { zahlbetrag: open, aufstellung: null, zahlbetragProblem: null };
  if (rechnung === null) return ohneAbzug;
  const { gross: gesamt, duePayable } = rechnung;
  const rest = duePayable - (erledigt.summe - zugeordneteAnzahlung(rechnung, erledigt.zahlungen));
  if (rest >= open) return ohneAbzug;
  if (rest <= 0) return { zahlbetrag: 0, aufstellung: null, zahlbetragProblem: nichtsZuZahlen(rechnung) };
  const gezahlt = gesamt - rest;
  return { zahlbetrag: rest, aufstellung: { gesamt, gezahlt: gezahlt < RUNDUNG_UNTER ? null : gezahlt, rest }, zahlbetragProblem: null };
}

const etwaGleich = (a: Cents, b: Cents) => Math.abs(a - b) < RUNDUNG_UNTER;

/**
 * Was von den Zahlungen die Anzahlung ist. Eine über genau ihren Betrag ist es, auch wenn die Bank sie erst nach der
 * Rechnung bucht, eine über den Zahlbetrag nicht. Sind beide gleich hoch oder passt keine genau, entscheidet der Buchungstag.
 */
function zugeordneteAnzahlung({ gross, duePayable }: RechnungsBetraege, zahlungen: readonly ZugeordneteZahlung[]): Cents {
  const anzahlung = gross - duePayable;
  if (anzahlung < RUNDUNG_UNTER) return 0;
  const amBetragErkennbar = !etwaGleich(anzahlung, duePayable);
  const genau = amBetragErkennbar && zahlungen.find((z) => etwaGleich(z.betrag, anzahlung));
  if (genau) return genau.betrag;
  const vorher = zahlungen.filter((z) => z.vorDerRechnung && !(amBetragErkennbar && etwaGleich(z.betrag, duePayable)));
  return Math.min(
    vorher.reduce((sum, z) => sum + z.betrag, 0),
    anzahlung,
  );
}

function nichtsZuZahlen({ gross, duePayable }: RechnungsBetraege): string {
  if (duePayable <= 0) return "Laut E-Rechnung ist nichts mehr zu zahlen: die geleistete Zahlung im Bankabgleich zuordnen";
  if (gross - duePayable < RUNDUNG_UNTER) return "Laut E-Rechnung ist nichts mehr zu zahlen";
  return "Der Restbetrag der E-Rechnung ist schon bezahlt: im Bankabgleich prüfen, ob die Anzahlung zugeordnet ist";
}
