import {
  amountError,
  type CarDrive,
  type CarPrivateUse,
  formatDecimal,
  parseEuro,
  type PrivateUseRate,
  privateUseMonth,
  suggestedPrivateUseRate,
  vehicleOpeningDateIssue,
} from "@haben/core";

/*
 * Stand des Formulars für ein gemietetes oder geleastes Fahrzeug (LeasedVehicleForm.tsx, #3085) und was daraus folgt:
 * Satzvorschlag ab „Leasing ab“, Betrag je Monat, Fehler je Feld und die Werte zum Speichern. Ohne React, damit es sich
 * für sich prüfen lässt.
 */

export interface LeasedVehicleValues {
  name: string;
  listPrice: number;
  drive: CarDrive;
  rate: PrivateUseRate;
  vat: boolean;
  leaseStart: string;
  openingDate: string | null;
  leaseEnd: string | null;
  note: string;
}

/** Bearbeitbarer Stand; der Listenpreis als getippter Text, leere Tage als "" */
export type LeasedVehicleState = Omit<LeasedVehicleValues, "listPrice" | "openingDate" | "leaseEnd"> & {
  listPrice: string;
  openingDate: string;
  leaseEnd: string;
  rateTouched: boolean;
};

export type LeasedVehicleErrorKey = "name" | "listPrice" | "leaseStart" | "openingDate" | "leaseEnd";

export function leasedVehicleState(initial: LeasedVehicleValues | null): LeasedVehicleState {
  return {
    name: initial?.name ?? "",
    listPrice: initial ? formatDecimal(initial.listPrice) : "",
    drive: initial?.drive ?? "elektro",
    rate: initial?.rate ?? 25,
    // Ein gespeicherter Satz bleibt, auch wenn der Vorschlag heute ein anderer wäre
    rateTouched: initial !== null,
    vat: initial?.vat ?? true,
    leaseStart: initial?.leaseStart ?? "",
    openingDate: initial?.openingDate ?? "",
    leaseEnd: initial?.leaseEnd ?? "",
    note: initial?.note ?? "",
  };
}

/** Alles, was das Formular aus dem Stand braucht; `values` ist null, solange ein Feld nicht stimmt */
export function readLeasedVehicle(v: LeasedVehicleState) {
  const listPrice = parseEuro(v.listPrice);
  // Satz nach Antrieb, Listenpreis und Beginn des Leasings (BMF 05.11.2021, Rdnr. 21), bis er von Hand gewählt wurde
  const suggestion = suggestedPrivateUseRate(v.drive, listPrice ?? 0, v.leaseStart);
  const rate = v.rateTouched ? v.rate : suggestion;
  const use: CarPrivateUse | null = listPrice !== null && listPrice > 0 ? { listPrice, drive: v.drive, rate, vat: v.vat } : null;
  const errors: Record<LeasedVehicleErrorKey, string | null> = {
    name: v.name.trim() === "" ? "Trag eine Bezeichnung ein." : null,
    listPrice: use ? null : amountError("den Bruttolistenpreis", 4_500_000),
    leaseStart: v.leaseStart ? null : "Wähle den Tag, ab dem du das Fahrzeug nutzt.",
    openingDate: vehicleOpeningDateIssue(v.openingDate || null, v.leaseStart),
    leaseEnd: leaseEndIssue(v),
  };
  const valid = Object.values(errors).every((e) => e === null);
  const values: LeasedVehicleValues | null =
    valid && use
      ? {
          name: v.name.trim(),
          listPrice: use.listPrice,
          drive: v.drive,
          rate,
          vat: v.vat,
          leaseStart: v.leaseStart,
          openingDate: v.openingDate || null,
          leaseEnd: v.leaseEnd || null,
          note: v.note,
        }
      : null;
  return { suggestion, rate, monthly: use ? privateUseMonth(use) : null, errors, values };
}

/** Das Ende liegt nicht vor dem Beginn und nicht vor „In Haben ab“ (wie leasedVehicleInputSchema) */
function leaseEndIssue(v: LeasedVehicleState): string | null {
  if (!v.leaseEnd) return null;
  if (v.leaseStart && v.leaseEnd < v.leaseStart) return "Das Ende liegt vor dem Beginn.";
  if (v.openingDate && v.leaseEnd < v.openingDate) return "Das Ende liegt vor „In Haben ab“.";
  return null;
}
