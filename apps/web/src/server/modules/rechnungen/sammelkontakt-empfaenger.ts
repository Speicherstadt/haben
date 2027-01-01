import { gekuerzterDateiname, kontaktMitEmpfaenger } from "@haben/core";
import { type Buyer, type Empfaenger, kaeuferAusEmpfaenger, readEInvoiceDocument } from "@haben/dokumente";
import { z } from "zod";
import { land } from "../../../lib/land.ts";
import { schema } from "../../db/index.ts";
import type { Invoice } from "./invoices.ts";
import type { TakenOverInvoice } from "./rechnung-uebernehmen.ts";

/*
 * Empfänger einer übernommenen Rechnung auf einem Sammelkontakt (#4484): erst der Käufer der E-Rechnung (BT-44, Anschrift
 * BG-8, E-Mail BT-49 oder BT-58), sonst die Angaben aus der REST-API oder dem Formular. Er kommt in den Käuferstand und wird
 * mit der Rechnung versiegelt; der Kontakt daneben bleibt der Schuldner.
 */

const HOECHSTENS = 200;

/**
 * Eine Zeile ohne Steuer- und Richtungszeichen, höchstens 200 Zeichen: Den Text der E-Rechnung bestimmt, wer bestellt hat,
 * und festgeschrieben lässt er sich nicht mehr berichtigen
 */
const bereinigt = (wert = "") => gekuerzterDateiname(wert.replace(/\s+/g, " "), HOECHSTENS).trim();

/** Gekürzt statt abgelehnt: `buyerContact` der REST-API kennt keine Länge, und die Anschrift steht nicht im Formular */
const feld = z.string().transform(bereinigt).optional();

/** Der Empfänger aus Formular oder REST-API, wenn die Datei keinen nennt */
export const empfaengerSchema = z.strictObject({
  name: z.string().transform(bereinigt),
  strasse: feld,
  plz: feld,
  ort: feld,
  land: feld,
  email: feld,
});

type Element = ReturnType<typeof readEInvoiceDocument>["root"];

/** Der erste Wert je Begriff der EN 16931 unterhalb eines Elements */
function werte(element: Element, gefunden = new Map<string, Element>()): Map<string, Element> {
  for (const kind of element.children) {
    if (kind.term && !gefunden.has(kind.term)) gefunden.set(kind.term, kind);
    werte(kind, gefunden);
  }
  return gefunden;
}

/** Nur die Angaben, die etwas enthalten; ohne Name gibt es keinen Empfänger */
function ohneLeere({ name, ...rest }: Record<string, string | undefined>): Empfaenger | undefined {
  const sauber = bereinigt(name);
  if (!sauber) return undefined;
  const belegt = Object.entries(rest).flatMap(([schluessel, wert]) => (bereinigt(wert) ? [[schluessel, bereinigt(wert)]] : []));
  return { name: sauber, ...Object.fromEntries(belegt) };
}

/** Der Käufer (BG-7) der E-Rechnung; eine Datei, die sich nicht lesen lässt, nennt keinen */
export function empfaengerAusXml(xml: string): Empfaenger | undefined {
  try {
    const kaeufer = werte(readEInvoiceDocument(xml).root).get("BG-7");
    if (!kaeufer) return undefined;
    const b = werte(kaeufer);
    const wert = (term: string) => b.get(term)?.value;
    // BT-49 ist nur mit dem Schema „EM“ eine E-Mail-Adresse, sonst etwa eine Leitweg-ID
    const elektronisch = b.get("BT-49")?.attributes.schemeID === "EM" ? wert("BT-49") : undefined;
    return ohneLeere({
      name: wert("BT-44"),
      strasse: wert("BT-50"),
      adresszusatz: wert("BT-51"),
      plz: wert("BT-53"),
      ort: wert("BT-52"),
      land: wert("BT-55"),
      email: elektronisch ?? wert("BT-58"),
    });
  } catch {
    return undefined;
  }
}

/** Was die Übernahme in den Käuferstand schreibt; nur, wenn der Kontakt jetzt ein Sammelkontakt ist */
export function empfaengerDerUebernahme(p: Pick<TakenOverInvoice, "contact" | "xml" | "empfaenger">): Empfaenger | undefined {
  if (!p.contact.isSammelkontakt) return undefined;
  return (p.xml ? empfaengerAusXml(p.xml) : undefined) ?? (p.empfaenger ? ohneLeere({ ...p.empfaenger }) : undefined);
}

/** Der Kunde im Buchungstext; Storno und Korrektur ohne eigenen Empfänger nennen den ihres Originals */
export function buchungsName(beleg: TakenOverInvoice): string {
  const empfaenger = empfaengerDerUebernahme(beleg) ?? (beleg.storno ?? beleg.korrektur?.original)?.buyer?.empfaenger;
  return kontaktMitEmpfaenger(beleg.contact.name, empfaenger?.name);
}

/** Ob Haben die Rechnung übernommen hat (Fremdsystem oder Lexware Office), statt sie selbst auszustellen */
export const istUebernommen = (beleg: Pick<Invoice, "externalSource" | "lexofficeVoucherId">): boolean =>
  beleg.externalSource === schema.FREMDSYSTEM || beleg.lexofficeVoucherId !== null;

/**
 * An wen das Schreiben zu einem Beleg aus Haben geht, wenn der den Empfänger statt des Sammelkontakts nennt (#4486);
 * sonst null
 */
export function kaeuferLautBeleg(beleg: Invoice): Buyer | null {
  return beleg.buyer && !istUebernommen(beleg) ? kaeuferAusEmpfaenger(beleg.buyer, beleg, land.inland) : null;
}

export type EmpfaengerBeleg = Pick<Invoice, "buyer" | "xml" | "externalSource" | "lexofficeVoucherId">;

/** Empfänger aus dem Käuferstand, vor #4484 aus der gespeicherten E-Rechnung; die festgeschriebene Zeile bleibt, wie sie ist */
export function gespeicherterEmpfaenger(beleg: EmpfaengerBeleg): Empfaenger | undefined {
  return beleg.buyer?.empfaenger ?? (istUebernommen(beleg) && beleg.xml ? empfaengerAusXml(beleg.xml) : undefined);
}
