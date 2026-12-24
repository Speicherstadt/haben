import type { Allocation, Recurrence } from "@haben/core";

/** Werte des Dauerbeleg-Formulars, wie es sie speichert und an den Server schickt (#1975, #3298) */
export interface DauerbelegValues {
  name: string;
  supplierName: string;
  supplierUstId: string;
  supplierContactId: string | null;
  reference: string;
  payment: "bank" | "privat" | "kasse";
  /** Positionen der Vorlage (#1975): Kategorie, Beschreibung, Schlüssel und an einer Entnahme der Verweis auf ihre Zeile */
  amounts: {
    taxRate: 1900 | 700 | 0;
    net: number;
    tax: number;
    category: string;
    /** Eigenes Sachkonto zur Kategorie (#3673); ohne gilt das Konto der Kategorie */
    ownAccountId?: string | null;
    description?: string;
    kost1Id?: string | null;
    kost2Id?: string | null;
    key?: string;
    parentKey?: string | null;
    /** Nur an einer Entnahme: die Fläche, aus der ihr Betrag entsteht (#2812) */
    allocation?: Allocation | null;
  }[];
  taxShown: boolean;
  /** Kleinbetragsrechnung: Endbetrag mit Steuersatz bis 250 € je Termin (§ 33 UStDV, #1101) */
  kleinbetrag: boolean;
  note: string;
  recurrence: Recurrence;
  nextDate: string;
  /** Ankertag (1–31): Tag im Monat, an dem die Folgetermine nach dem ersten liegen (#3390) */
  anchorDay: number;
  /** Vertragsbeginn (gilt ab), optional; steuert den Lauf nicht (#3274) */
  startDate: string | null;
  endDate: string | null;
  dueDays: number;
}

/** Erster Tag des nächsten Monats als Vorschlag für den ersten Beleg */
export function naechsterMonatserster(today: string): string {
  const [jahr, monat] = today.split("-").map(Number);
  if (!jahr || !monat) return "";
  return new Date(Date.UTC(jahr, monat, 1)).toISOString().slice(0, 10);
}

/** Leeres Formular für einen neuen Dauerbeleg (#3298); der Ankertag kommt vom ersten Termin (#3390) */
export function leererDauerbeleg(today: string): DauerbelegValues {
  const nextDate = naechsterMonatserster(today);
  return {
    name: "",
    supplierName: "",
    supplierUstId: "",
    supplierContactId: null,
    reference: "",
    payment: "bank",
    amounts: [{ taxRate: 0, net: 0, tax: 0, category: "" }],
    taxShown: false,
    kleinbetrag: false,
    note: "",
    recurrence: "P1M",
    nextDate,
    anchorDay: Number(nextDate.slice(8, 10)),
    // Vorbelegt mit dem ersten Termin, änderbar; leer erlaubt (#3274)
    startDate: nextDate,
    endDate: null,
    dueDays: 0,
  };
}

/**
 * Positionen fürs Formular ohne eigene Konten, die nicht zum Kontenrahmen der Firma gehören (#3673): Ein Konto gilt nur in
 * seinem Kontenrahmen. Nach einem Wechsel bleibt die Kategorie, wie beim Lauf (`mitEigenenKonten`), und das neue Konto wählt
 * man selbst; `konten` sind die der Firma, auch archivierte.
 */
export function ohneFremdeKonten(amounts: DauerbelegValues["amounts"], konten: readonly { id: string }[]): DauerbelegValues["amounts"] {
  return amounts.map((zeile) => {
    if (zeile.ownAccountId == null || konten.some((k) => k.id === zeile.ownAccountId)) return zeile;
    const { ownAccountId: _fremd, ...rest } = zeile;
    return rest;
  });
}
