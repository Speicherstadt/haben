import { eroeffnungsbilanz, wirtschaftsjahrZu } from "@haben/core";
import { buildEroeffnungsbilanzPdf, companyFilename } from "@haben/dokumente";
import { UserError } from "../../errors.ts";
import { gebuchteBargruendung } from "../buchhaltung/index.ts";
import { loadCompany, wirtschaftsjahrEinstellung } from "../stammdaten/index.ts";
import { firmaOf } from "./hinterlegung.ts";

/*
 * Eröffnungsbilanz einer GmbH oder UG zum Gründungstag (§ 242 Abs. 1 HGB, #4172) aus der Buchung der Bargründung. Spätere
 * Buchungen, auch die Einzahlung, ändern sie nicht.
 */

export class EroeffnungsbilanzError extends UserError {}

/** Gründungstag, wenn das Wirtschaftsjahr `year` mit der gebuchten Bargründung beginnt; sonst null */
export async function eroeffnungsbilanzStand(year: number): Promise<{ stichtag: string } | null> {
  const gruendung = await gebuchteBargruendung();
  if (!gruendung || wirtschaftsjahrZu(gruendung.tag, wirtschaftsjahrEinstellung(await loadCompany())).jahr !== year) return null;
  return { stichtag: gruendung.tag };
}

export async function eroeffnungsbilanzPdf(today: string): Promise<{ filename: string; pdf: Uint8Array }> {
  const gruendung = await gebuchteBargruendung();
  if (!gruendung) throw new EroeffnungsbilanzError("Am Gründungsdatum der Firmendaten steht keine Gründungsbuchung mit dem Stammkapital.");
  const firma = firmaOf(await loadCompany());
  if (!firma.name.trim()) throw new EroeffnungsbilanzError("Der Name der Gesellschaft fehlt in den Firmendaten.");
  return {
    filename: companyFilename(`Eroeffnungsbilanz-${gruendung.tag}`, firma.name, "pdf"),
    pdf: buildEroeffnungsbilanzPdf(eroeffnungsbilanz(firma, gruendung), today),
  };
}
