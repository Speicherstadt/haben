import { sphaerenAktiv, type Rechtsform } from "@haben/core";
import type { Db, Tx } from "../../db/index.ts";
import { listCostCenters } from "./kostenstellen.ts";

/** Eine Position oder ein Teil mit Aufwand oder Ertrag; `ort` nennt sie in der Meldung, etwa „Position 2.1“ */
export interface SphaerenPosition {
  ort: string;
  kost1Id?: string | null;
}

/** Wo die Sphäre einer Kostenstelle entsteht. Ohne KOST1-Kostenstelle zeigen die Masken kein Feld. */
export const SPHAERE_ANLEGEN = "Kostenstellen mit Sphäre legst du unter Einstellungen › Eigene Konten › Kostenstellen an";

/**
 * Welche Positionen keine KOST1 mit Sphäre tragen (#3325), alle auf einmal; null = nichts fehlt oder Sphären sind aus.
 * Geprüft wird die Eingabe, nicht das Journal: Je nach Verfahren stehen die Erlöse einer Rechnung erst in einer Folgebuchung.
 */
export async function ohneSphaere(
  q: Db | Tx,
  firma: { rechtsform: Rechtsform; sphaeren: boolean },
  positionen: readonly SphaerenPosition[],
): Promise<string | null> {
  if (!sphaerenAktiv(firma) || positionen.length === 0) return null;
  const stellen = new Map((await listCostCenters(q)).map((stelle) => [stelle.id, stelle]));
  const fehlend = positionen.flatMap(({ ort, kost1Id }) => {
    const stelle = kost1Id ? stellen.get(kost1Id) : undefined;
    if (stelle?.sphaere) return [];
    return [stelle ? `${ort} (KOST1 „${stelle.code}“)` : ort];
  });
  return fehlend.length > 0 ? `${fehlend.join(" und ")} ohne Sphäre` : null;
}
