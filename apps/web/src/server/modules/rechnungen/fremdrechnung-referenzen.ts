import type { IncomingInvoice } from "@haben/dokumente";
import { z } from "zod";

/*
 * Bestellnummer (BT-13), Auftragsnummer (BT-14) und Verwendungszweck (BT-83) einer Rechnung aus einem Fremdsystem (#2554).
 * Sie kommen aus der E-Rechnung oder den Angaben der REST-API und dienen dem Bankabgleich: Zahlungsdienstleister nennen die
 * Bestellnummer, Kunden überweisen mit dem Verwendungszweck der Rechnung. Gebucht wird mit ihnen nichts.
 * EN 16931 gibt keiner der drei eine Höchstlänge. 100 Zeichen wie bei Rechnungsentwürfen (order-references.ts); der
 * Verwendungszweck darf so lang sein wie der unstrukturierte einer SEPA-Überweisung (EPC SCT Rulebook, AT-05: 140 Zeichen).
 */

const nummer = (feld: string) => z.string().trim().max(100, `${feld} darf höchstens 100 Zeichen lang sein.`);
const zweck = z.string().trim().max(140, "Verwendungszweck darf höchstens 140 Zeichen lang sein.");

/** Felder für das Formular zum Übernehmen; leer = keine */
export const fremdReferenzFelder = {
  /** Bestellnummer des Kunden (BT-13) */
  buyerOrderReference: nummer("Bestellnummer").default(""),
  /** Auftragsnummer im Fremdsystem (BT-14) */
  sellerOrderReference: nummer("Auftragsnummer").default(""),
  /** Verwendungszweck der Rechnung (BT-83) */
  paymentReference: zweck.default(""),
};

/** Dieselben Felder in den Angaben der REST-API, alle optional */
export const fremdReferenzAngaben = {
  buyerOrderReference: nummer("Bestellnummer").optional().describe("Bestellnummer des Kunden, in der E-Rechnung BT-13"),
  sellerOrderReference: nummer("Auftragsnummer").optional().describe("Auftragsnummer im Fremdsystem, in der E-Rechnung BT-14"),
  paymentReference: zweck.optional().describe("Verwendungszweck, mit dem der Kunde überweist, in der E-Rechnung BT-83; der Bankabgleich sucht ihn im Umsatz"),
};

export interface FremdReferenzen {
  buyerOrderReference: string;
  sellerOrderReference: string;
  paymentReference: string;
}

export const KEINE_REFERENZEN: FremdReferenzen = { buyerOrderReference: "", sellerOrderReference: "", paymentReference: "" };

const NAMEN: Record<keyof FremdReferenzen, string> = {
  buyerOrderReference: "Bestellnummer",
  sellerOrderReference: "Auftragsnummer",
  paymentReference: "Verwendungszweck",
};

/** Was die E-Rechnung nennt; fehlt ein Feld, ist es leer */
export function referenzenDerDatei(invoice: Pick<IncomingInvoice, keyof FremdReferenzen>): FremdReferenzen {
  return {
    buyerOrderReference: invoice.buyerOrderReference?.trim() ?? "",
    sellerOrderReference: invoice.sellerOrderReference?.trim() ?? "",
    paymentReference: invoice.paymentReference?.trim() ?? "",
  };
}

/**
 * Referenzen der Datei mit den Angaben der REST-API: Was die E-Rechnung nennt, gilt, und eine abweichende Angabe steht als
 * Hinweis da; was sie nicht nennt, kommt aus den Angaben.
 */
export function referenzenMitAngaben(
  datei: FremdReferenzen,
  angaben: Partial<Record<keyof FremdReferenzen, string | undefined>>,
): { referenzen: FremdReferenzen; hinweise: string[] } {
  const referenzen = { ...datei };
  const hinweise: string[] = [];
  for (const feld of Object.keys(NAMEN) as (keyof FremdReferenzen)[]) {
    const angabe = angaben[feld];
    if (angabe === undefined || angabe === "") continue;
    if (!datei[feld]) referenzen[feld] = angabe;
    else if (angabe !== datei[feld])
      hinweise.push(`Die REST-API nennt ${NAMEN[feld]} „${angabe}“, die E-Rechnung „${datei[feld]}“; vorgeschlagen ist der Wert aus der E-Rechnung.`);
  }
  return { referenzen, hinweise };
}
