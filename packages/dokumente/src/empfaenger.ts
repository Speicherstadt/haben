import { istKleinbetragsrechnung, type TaxTreatment, treatmentIssues } from "@haben/core";
import { COUNTRY_CODES } from "@speicherstadt/einvoice/code-lists";
import { isPrintable } from "./printable-text.ts";
import type { Buyer, InvoiceDocument } from "./types.ts";

/** Was am Beleg darüber entscheidet, welche Angaben zum Empfänger er braucht */
type Beleg = Pick<InvoiceDocument, "format" | "currency"> & { variant?: string | null | undefined; gross: number; taxTreatment: TaxTreatment };

/**
 * Käufer eines Belegs, den Haben selbst ausstellt, hinter einem Sammelkontakt (#4486): Name und Anschrift des Empfängers
 * (§ 14 Abs. 4 Satz 1 Nr. 1 UStG). Vom Kontakt bleiben nur die Kennungen des Kontos und, wenn der Empfänger keine nennt,
 * die E-Mail-Adresse, ohne die eine XRechnung nicht geht; Anschrift, Zusatz, Anrede, Ansprechpartner und USt-IdNr.
 * gehören nicht zum Empfänger und werden nie mit seinem Namen gemischt.
 *
 * null, wenn die Angaben für den Beleg nicht reichen oder sich nicht ins PDF/A setzen lassen; dann nennt er wie bisher den
 * Kontakt, damit ein Storno immer möglich bleibt. Ohne Anschrift reicht der Name nur bei der Kleinbetragsrechnung (§ 33 UStDV). Behandlungen, die eine USt-IdNr.
 * oder einen bestimmten Sitz verlangen, prüft treatmentIssues wie beim Festschreiben.
 */
export function kaeuferAusEmpfaenger(kaeufer: Buyer, beleg: Beleg, inland: string): Buyer | null {
  const { empfaenger } = kaeufer;
  if (!empfaenger) return null;
  const { name, strasse = "", plz = "", ort = "", adresszusatz, email = kaeufer.email } = empfaenger;
  // Nur das Land darf vom Sammelkontakt kommen, wenn der Empfänger keines nennt: Er wird je Land angelegt
  const land = (empfaenger.land || kaeufer.land).toUpperCase();
  const anschrift = (strasse && plz && ort) || istKleinbetragsrechnung(beleg);
  const steuer = treatmentIssues(
    beleg.taxTreatment,
    { rates: [], buyerCountry: land, buyerPostalCode: plz, correctsInvoice: true, sellerUstId: "-", exemptionReason: "-" },
    inland,
  );
  // Den Empfänger bestimmt, wer bestellt hat, und versiegelt ändert ihn niemand: Ein Zeichen ohne Glyphe sperrte sonst
  // jedes Storno (PDF/A, #3363)
  const druckbar = [name, adresszusatz, strasse, plz, ort, email].every((wert) => isPrintable(wert ?? ""));
  if (!name || !anschrift || !druckbar || !COUNTRY_CODES.has(land) || steuer.length > 0) return null;
  const { kundennummer, leitwegId, unsereLieferantennummer } = kaeufer;
  return {
    name,
    ...(adresszusatz ? { adresszusatz } : {}),
    strasse,
    plz,
    ort,
    land,
    ...(email ? { email } : {}),
    ...(kundennummer ? { kundennummer } : {}),
    ...(leitwegId ? { leitwegId } : {}),
    ...(unsereLieferantennummer ? { unsereLieferantennummer } : {}),
    empfaenger,
  };
}

/** Der Beleg mit dem Empfänger als Käufer, soweit dessen Angaben reichen; sonst unverändert */
export function belegAnEmpfaenger(beleg: InvoiceDocument): InvoiceDocument {
  const { format, currency, variant, totals, taxTreatment = "regulaer" } = beleg;
  const buyer = kaeuferAusEmpfaenger(beleg.buyer, { format, currency, variant, gross: totals.gross, taxTreatment }, beleg.seller.land);
  return buyer ? { ...beleg, buyer } : beleg;
}
