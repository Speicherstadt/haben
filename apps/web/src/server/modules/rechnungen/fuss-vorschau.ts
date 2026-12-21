import { footerValues, type FooterValues } from "@haben/core";
import { footerColumns, legalLines } from "@haben/dokumente";
import { db } from "../../db/index.ts";
import { loadCompany, markenprofilFuerBeleg } from "../stammdaten/index.ts";
import { mitProfil, sellerFrom } from "./invoice-document.ts";

/**
 * Für die Vorschau der Karte „Fußzeile“ (#1651): die automatische Fußzeile, die Pflichtangaben der Gesellschaft je
 * Angabe und die Werte der Platzhalter für die eigenen Spalten, alles aus dem Verkäufer der Belege, also mit der
 * Abweichende Postanschrift (#923) und den Kontaktangaben des Markenprofils (#245)
 */
export async function footerPreview(profil?: string | null): Promise<{ automatic: string[][]; legal: string[]; values: FooterValues }> {
  const seller = mitProfil(sellerFrom(await loadCompany()), await markenprofilFuerBeleg(db, profil));
  return { automatic: footerColumns(seller), legal: legalLines(seller.legalInfo), values: footerValues(seller) };
}
