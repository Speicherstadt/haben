import { type DocumentElement, readEInvoiceDocument } from "@speicherstadt/einvoice/read-document";

/** Zahlungsarten BT-81 (UNTDID 4461), mit denen der Lieferant selbst abbucht: 49 Lastschrift, 59 SEPA-Lastschrift */
const EINZUG = new Set(["49", "59"]);

const nennt = (element: DocumentElement): boolean => (element.term === "BT-81" ? EINZUG.has(element.value ?? "") : element.children.some(nennt));

/** Zieht der Aussteller dieser E-Rechnung den Betrag per Lastschrift ein? `parseEInvoiceXml` liest die Zahlungsart nicht */
export const perLastschrift = (xml: string): boolean => nennt(readEInvoiceDocument(xml).root);
