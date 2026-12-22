import { compactIban } from "@haben/core";
import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { supplierSuggestion } from "./lieferantenvorschlag.ts";

/** Von der KI gelesene IBAN, die von der des Kontakts abweicht; beide ohne Leerzeichen */
export interface KiIbanAbweichung {
  kontaktIban: string;
  geleseneIban: string;
  /** Wörtlicher Ausschnitt des Belegs, in dem die IBAN steht, wenn die KI ihn nennt */
  fundstelle: string | null;
}

/**
 * Abweichende IBAN auf einem PDF oder Foto (#487), nur als Hinweis auf der Belegseite: Die KI kann sich verlesen, deshalb
 * sperrt er nichts und verlangt keine Entscheidung. Bewusst getrennt vom Abgleich der E-Rechnung (#410) und von
 * document-payees.ts im Modul bank: Eine gelesene IBAN geht nie in SEPA-Datei, GiroCode oder Bankabgleich. Eine IBAN mit
 * falscher Prüfziffer (ISO 13616) gilt als verlesen und ergibt keinen Hinweis.
 */
export async function kiIbanAbweichung(documentId: string): Promise<KiIbanAbweichung | null> {
  const [kontakt] = await db
    .select({ iban: schema.contacts.iban })
    .from(schema.documents)
    .innerJoin(schema.contacts, eq(schema.contacts.id, schema.documents.supplierContactId))
    .where(eq(schema.documents.id, documentId));
  const kontaktIban = compactIban(kontakt?.iban ?? "");
  if (kontaktIban === "") return null;
  const { iban: gelesen } = await supplierSuggestion(documentId);
  if (gelesen?.source !== "ki" || !gelesen.valid || gelesen.iban === kontaktIban) return null;
  return { kontaktIban, geleseneIban: gelesen.iban, fundstelle: gelesen.fundstelle };
}
