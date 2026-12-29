import { type Allocation, formatDecimal } from "@haben/core";
import type { DocumentFields, DocumentRows } from "./-beleg-felder.ts";
import { abweichendeSteuer, positionenAusDetail } from "./-beleg-laden.ts";
import type { Basis, PositionState, SteuerLautBeleg } from "./-beleg-positionen.ts";
import { neuerAnteil } from "./-beleg-privatanteil.ts";
import { documentFigures, documentInput } from "./-beleg-pruefung.ts";
import { betrieblichJeSatz } from "./-beleg-summen.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";

// Tests zur Steuer der Entnahmen: einen Beleg öffnen und das Formular abschicken. Was der Server daraus macht, rechnen die
// Tests selbst, denn nur sie dürfen an der index.ts des Moduls vorbei importieren (scripts/modulgrenzen)

export const felder = {
  ...{ supplierName: "Funknetz Mobil GmbH", supplierUstId: "", supplierContactId: null, invoiceNumber: "MF-0815", note: "" },
  ...{ documentDate: "2026-11-04", dueDate: "", serviceFrom: "", serviceTo: "", currency: "EUR", reverseCharge: null },
  ...{ payment: "bank", vorsteuerAnteil: "", erstattetBezahltes: false, teilleistungen13b: false, confirmedRate: null },
  ...{ exchangeRate: "", exchangeRateGeladen: null, exchangeRateDate: "", assetMethod: "linear" },
} as unknown as DocumentFields;
export const detail = (abrechnung: object | null = null) =>
  ({
    document: { vorsteuerAbzug: true, currency: "EUR", abrechnung },
    amounts: [],
    privatanteilAmBeleg: false,
    kleinunternehmer: false,
    kleinunternehmerStand: { aenderungen: [], aktuell: false },
    ohneVorsteuerabzug: false,
  }) as unknown as Detail;

export type Zeile = readonly [category: string, net: number, tax: number, taxRate?: number];

/** Ein gespeicherter Beleg, geöffnet wie im Formular: Positionen und die Steuer, die als „laut Beleg“ kommt; `dazu` je Zeile */
export function oeffne(zeilen: readonly Zeile[], basis: Basis, dazu: readonly { parentId?: number; kost1Id?: string; allocation?: Allocation }[] = []) {
  const positionen = zeilen.map(([category, net, tax, taxRate = 1900], i) => ({
    ...{ category, ownAccountId: null, description: "", taxRate, net, tax, originalNet: null, parentId: null, ...dazu[i] },
  }));
  const saetze = [...new Set(positionen.map((p) => p.taxRate))].map((taxRate) => {
    const summe = (feld: "net" | "tax") => positionen.reduce((s, p) => (p.taxRate === taxRate ? s + p[feld] : s), 0);
    return { taxRate, net: summe("net"), tax: summe("tax"), originalNet: null, originalTax: null };
  });
  const steuer: SteuerLautBeleg = Object.fromEntries(abweichendeSteuer(positionen, saetze, false, false).map((a) => [a.taxRate, formatDecimal(a.tax)]));
  return { positionen: positionenAusDetail(positionen, saetze, false, basis), saetze, steuer };
}

export const stand = (positionen: PositionState[], steuerLautBeleg: SteuerLautBeleg, basis: Basis) =>
  ({ positionen, steuerLautBeleg, zusatzSaetze: [], verworfeneSaetze: [], vorsteuerAnteile: {}, gesamt: "", basis }) as unknown as DocumentRows;

/** Was das Formular beim Speichern schickt, und was die Vorschau dem Betrieb zeigt */
export function abgeschickt(positionen: PositionState[], steuerLautBeleg: SteuerLautBeleg, basis: Basis, reverseCharge: "eu" | null = null) {
  const f = { ...felder, reverseCharge } as DocumentFields;
  const z = stand(positionen, steuerLautBeleg, basis);
  const zahlen = documentFigures(f, z, detail(), false);
  return { eingabe: documentInput(f, z, zahlen), vorschau: betrieblichJeSatz(zahlen) };
}

/** Neu erfasste Positionen mit „davon privat“ als Prozentsatz; ohne Prozentsatz ganz betrieblich */
export function erfasst(zeilen: readonly (readonly [...Zeile, prozent: string])[], basis: Basis): PositionState[] {
  return zeilen.flatMap(([category, net, tax, taxRate, prozent]) => {
    const position = oeffne([[category, net, tax, taxRate]], basis).positionen[0]!;
    const neu = { ...position, imSatz: undefined };
    return prozent ? [neu, neuerAnteil(neu.key, neu.key + 100_000, prozent, taxRate)] : [neu];
  });
}

// 140,00 € Telefon netto zu 19 % (gerechnet 26,60 €), zur Hälfte privat
export const HAELFTE = [["telefon", 14_000, 2_660, 1900, "50"]] as const;
