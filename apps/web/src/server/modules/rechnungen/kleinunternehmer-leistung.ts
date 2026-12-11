import { kleinunternehmerFuerLeistungstag, type TaxTreatment } from "@haben/core";
import type { Db, Tx } from "../../db/index.ts";
import { kleinunternehmerStand } from "../stammdaten/index.ts";

/**
 * Fällt die Leistung noch unter § 19 UStG (#2014)? Nur gefragt, wenn die Firma heute regelbesteuert ist und die Rechnung
 * § 19 wählt: Umsätze vor dem Übergang fallen weiter unter § 19 Abs. 1 (Abschn. 19.7 Abs. 1 Satz 1 UStAE), bei einem
 * Wechsel mitten im Jahr nicht (Abschn. 19.7 Abs. 1 Satz 2 und 3 UStAE, `kleinunternehmerFuerLeistungstag`). Sonst undefined, dann
 * prüft `outgoingTaxIssues` wie bisher nach dem Stand heute. Den Leistungstag bestimmt der Aufrufer (`leistungsdatum`, beim
 * Rechnungsaustausch der des Originals); der Stand kommt aus dem Verlauf der Firmendaten samt „Regelbesteuerung ab“ (#2772).
 */
export async function kleinunternehmerAmLeistungstag(
  heute: { kleinunternehmer: boolean },
  taxTreatment: TaxTreatment,
  leistungstag: string,
  q: Db | Tx,
): Promise<boolean | undefined> {
  if (heute.kleinunternehmer || taxTreatment !== "kleinunternehmer") return undefined;
  return kleinunternehmerFuerLeistungstag(await kleinunternehmerStand(q), leistungstag);
}
