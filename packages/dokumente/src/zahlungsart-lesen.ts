import { type DocumentElement, readEInvoiceDocument } from "@speicherstadt/einvoice/read-document";

/** Zahlungsarten BT-81 (UNTDID 4461), mit denen der Lieferant selbst abbucht: 49 Lastschrift, 59 SEPA-Lastschrift */
const EINZUG = new Set(["49", "59"]);

/** ZUGFeRD 1.0 trägt keine BT-Nummern, dort zählt der Elementname */
const istZahlungsart = (element: DocumentElement, eltern: string) =>
  element.term === "BT-81" || (element.name === "TypeCode" && eltern === "SpecifiedTradeSettlementPaymentMeans");

const nennt = (element: DocumentElement, eltern = ""): boolean =>
  istZahlungsart(element, eltern) ? EINZUG.has(element.value ?? "") : element.children.some((kind) => nennt(kind, element.name));

/** Zieht der Aussteller dieser E-Rechnung den Betrag per Lastschrift ein? `parseEInvoiceXml` liest die Zahlungsart nicht */
export const perLastschrift = (xml: string): boolean => nennt(readEInvoiceDocument(xml).root);
