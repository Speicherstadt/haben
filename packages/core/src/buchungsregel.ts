import { type KategorieAngabe, kategorieFehler } from "./direkt-kategorie.ts";
import { sphaerenEinnahmeFehler } from "./sphaeren-einnahmen.ts";
import type { DirectSuggestion } from "./direkt-vorschlag.ts";
import type { MatchTransaction } from "./matching.ts";
import { formatEuro, type Cents } from "./money.ts";

/*
 * Eigene Buchungsregeln für Zahlungen (#4497): Bedingungen auf Gegenpartei, Betrag und Verwendungszweck, Aktion ein
 * Buchungsvorschlag auf Kategorie und Steuersatz. Eine Regel schlägt nur vor; gebucht wird erst nach dem Bestätigen.
 * Die Reihenfolge der Regeln ist ihre Priorität, die erste passende und buchbare Regel gewinnt.
 */

export const BUCHUNGSREGEL_FELDER = ["gegenpartei", "betrag", "verwendungszweck"] as const;
export type BuchungsregelFeld = (typeof BUCHUNGSREGEL_FELDER)[number];

export const BUCHUNGSREGEL_OPERATOREN = ["ist", "istNicht", "enthaelt", "enthaeltNicht", "groesser", "kleiner"] as const;
export type BuchungsregelOperator = (typeof BUCHUNGSREGEL_OPERATOREN)[number];

/** Operatoren, die zu einem Textfeld gehören */
export const BUCHUNGSREGEL_TEXT_OPERATOREN = ["ist", "istNicht", "enthaelt", "enthaeltNicht"] as const;
/** Operatoren, die zu einem Betrag gehören */
export const BUCHUNGSREGEL_BETRAG_OPERATOREN = ["ist", "istNicht", "groesser", "kleiner"] as const;

export const istTextOperator = (operator: BuchungsregelOperator): boolean => (BUCHUNGSREGEL_TEXT_OPERATOREN as readonly string[]).includes(operator);

export const istBetragsOperator = (operator: BuchungsregelOperator): boolean => (BUCHUNGSREGEL_BETRAG_OPERATOREN as readonly string[]).includes(operator);

/** Eine Bedingung: Text bei Gegenpartei und Verwendungszweck, Betrag in Cent bei Betrag */
export interface BuchungsregelBedingung {
  feld: BuchungsregelFeld;
  operator: BuchungsregelOperator;
  text?: string;
  betrag?: Cents;
}

/** Eine eigene Buchungsregel mit aufgelöstem Ziel; die Konten stehen als IDs, leer heißt alle Konten */
export interface Buchungsregel {
  id: string;
  position: number;
  aktiv: boolean;
  /** Alle Bedingungen müssen zutreffen; false: eine genügt */
  alleBedingungen: boolean;
  alleKonten: boolean;
  kontoIds: readonly string[];
  bedingungen: readonly BuchungsregelBedingung[];
  ziel: KategorieAngabe;
}

const FELD_TEXT: Record<BuchungsregelFeld, string> = {
  gegenpartei: "Gegenpartei",
  betrag: "Betrag",
  verwendungszweck: "Verwendungszweck",
};

const OPERATOR_TEXT: Record<BuchungsregelOperator, string> = {
  ist: "ist",
  istNicht: "ist nicht",
  enthaelt: "enthält",
  enthaeltNicht: "enthält nicht",
  groesser: "größer als",
  kleiner: "kleiner als",
};

/** Textvergleich ohne Groß-/Kleinschreibung und ohne Leerzeichen am Rand */
const vergleichstext = (text: string): string => text.trim().toLowerCase();

/** Eine Bedingung an einem Umsatz; ohne den Wert zum Feld trifft sie nie */
export function buchungsregelBedingungTrifft(
  tx: Pick<MatchTransaction, "amount" | "counterpartyName" | "purpose">,
  bedingung: BuchungsregelBedingung,
): boolean {
  if (bedingung.feld === "betrag") {
    if (typeof bedingung.betrag !== "number" || !Number.isInteger(bedingung.betrag)) return false;
    switch (bedingung.operator) {
      case "ist":
        return tx.amount === bedingung.betrag;
      case "istNicht":
        return tx.amount !== bedingung.betrag;
      case "groesser":
        return tx.amount > bedingung.betrag;
      case "kleiner":
        return tx.amount < bedingung.betrag;
      default:
        return false;
    }
  }
  if (!bedingung.text?.trim()) return false;
  const wert = vergleichstext(bedingung.text);
  const umsatz = vergleichstext(bedingung.feld === "gegenpartei" ? tx.counterpartyName : tx.purpose);
  switch (bedingung.operator) {
    case "ist":
      return umsatz === wert;
    case "istNicht":
      return umsatz !== wert;
    case "enthaelt":
      return umsatz.includes(wert);
    case "enthaeltNicht":
      return !umsatz.includes(wert);
    default:
      return false;
  }
}

/** Ob die Bedingungen einer Regel am Umsatz zutreffen; ohne Bedingung trifft keine Regel */
export function buchungsregelTrifft(
  tx: Pick<MatchTransaction, "amount" | "counterpartyName" | "purpose">,
  regel: Pick<Buchungsregel, "alleBedingungen" | "bedingungen">,
): boolean {
  if (regel.bedingungen.length === 0) return false;
  const treffer = regel.bedingungen.map((bedingung) => buchungsregelBedingungTrifft(tx, bedingung));
  return regel.alleBedingungen ? treffer.every(Boolean) : treffer.some(Boolean);
}

/** Ob eine Regel für dieses Konto gilt */
export function buchungsregelGiltFuerKonto(regel: Pick<Buchungsregel, "alleKonten" | "kontoIds">, kontoId: string): boolean {
  return regel.alleKonten || regel.kontoIds.includes(kontoId);
}

/** Die Bedingung in einem Satz, etwa „Verwendungszweck enthält „WAREHOUSE_DAMAGE““ */
export function buchungsregelBedingungText(bedingung: BuchungsregelBedingung): string {
  const feld = FELD_TEXT[bedingung.feld];
  const operator = OPERATOR_TEXT[bedingung.operator];
  if (bedingung.feld === "betrag") return typeof bedingung.betrag === "number" ? `${feld} ${operator} ${formatEuro(bedingung.betrag)}` : `${feld} ${operator}`;
  return bedingung.text?.trim() ? `${feld} ${operator} „${bedingung.text.trim()}“` : `${feld} ${operator}`;
}

/** Alle Bedingungen einer Regel, verbunden mit „und“ oder „oder“ */
export function buchungsregelBeschreibung(regel: Pick<Buchungsregel, "alleBedingungen" | "bedingungen">): string {
  return regel.bedingungen.map(buchungsregelBedingungText).join(regel.alleBedingungen ? " und " : " oder ");
}

/**
 * Der erste Vorschlag aus den Regeln in ihrer Reihenfolge: Die erste Regel, die für das Konto gilt, deren Bedingungen
 * zutreffen und deren Ziel buchbar ist. Eine Regel mit nicht mehr buchbarem Ziel wird übersprungen, damit eine
 * archivierte Kontoangabe nicht jeden Vorschlag blockiert.
 */
export function buchungsregelVorschlag(
  tx: MatchTransaction,
  kontoId: string,
  regeln: readonly Buchungsregel[],
  kleinunternehmer: boolean,
  mitSphaeren: boolean,
): DirectSuggestion | null {
  for (const regel of regeln) {
    if (!regel.aktiv || !buchungsregelGiltFuerKonto(regel, kontoId)) continue;
    if (!buchungsregelTrifft(tx, regel)) continue;
    if (kategorieFehler(regel.ziel, kleinunternehmer) || sphaerenEinnahmeFehler(regel.ziel.kategorie, mitSphaeren)) continue;
    const beschreibung = buchungsregelBeschreibung(regel);
    return { kind: "kategorie", kategorie: regel.ziel, reasons: [beschreibung], regel: { id: regel.id, beschreibung } };
  }
  return null;
}
