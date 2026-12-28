import { bekannteIbans } from "@haben/core";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { girocodeAus } from "./girocode-vorschlag.ts";
import { supplierSuggestion } from "./lieferantenvorschlag.ts";

/** IBAN aus KI oder GiroCode, die der Kontakt nicht kennt; alle ohne Leerzeichen */
export interface KiIbanAbweichung {
  /** Aktive Bankverbindungen des Kontakts, die bevorzugte zuerst (#915) */
  kontaktIbans: string[];
  geleseneIban: string;
  /** Wörtlicher Ausschnitt des Belegs, in dem die IBAN steht, wenn die KI ihn nennt */
  fundstelle: string | null;
  ausGirocode?: true;
}

/**
 * Der Beleg, dessen Auslesung gilt: er selbst, nach „Neu erfassen“ (reenterDocument) der stornierte Vorgänger, auch über
 * mehrere Schritte. Die Neuerfassung nutzt dieselbe Datei, aber ohne die Auslesung der KI; liest die KI sie neu aus, gilt
 * die neue. `union` statt `union all` beendet die Suche auch, falls sich Belege im Kreis ersetzen.
 */
async function belegMitAuslesung(documentId: string) {
  const [zeile] = await db.execute<{ id: string; girocode: unknown }>(sql`with recursive kette(id, vorgaenger, ausgelesen) as (
    select id, replaces_document_id, extraction is not null from documents where id = ${documentId}
    union select d.id, d.replaces_document_id, d.extraction is not null
      from kette join documents d on d.id = kette.vorgaenger where not kette.ausgelesen
  ) select d.id, d.extraction->'girocode' as girocode from kette join documents d using(id) where ausgelesen`);
  return zeile;
}

/**
 * Abweichende IBAN auf einem PDF oder Foto (#487), nur als Hinweis auf der Belegseite: Die KI kann sich verlesen, deshalb
 * sperrt er nichts und verlangt keine Entscheidung. Bewusst getrennt vom Abgleich der E-Rechnung (#410) und von
 * document-payees.ts im Modul bank: Eine gelesene IBAN geht nie in SEPA-Datei, GiroCode oder Bankabgleich. Eine IBAN mit
 * falscher Prüfziffer (ISO 13616) gilt als verlesen und ergibt keinen Hinweis.
 */
export async function kiIbanAbweichung(documentId: string): Promise<KiIbanAbweichung | null> {
  const [kontakt] = await db
    .select({ iban: schema.contacts.iban, bankverbindungen: schema.contacts.bankverbindungen })
    .from(schema.documents)
    .innerJoin(schema.contacts, eq(schema.contacts.id, schema.documents.supplierContactId))
    .where(eq(schema.documents.id, documentId));
  const kontaktIbans = bekannteIbans(kontakt ?? {});
  if (kontaktIbans.length === 0) return null;
  const quelle = await belegMitAuslesung(documentId);
  if (!quelle) return null;
  const { iban: gelesen } = await supplierSuggestion(quelle.id);
  if (gelesen?.source === "ki" && gelesen.valid && !kontaktIbans.includes(gelesen.iban)) {
    return { kontaktIbans, geleseneIban: gelesen.iban, fundstelle: gelesen.fundstelle };
  }
  // Auch wenn die KI das bekannte Konto nennt, kann der aufgedruckte Code ein anderes enthalten.
  const code = girocodeAus(quelle);
  if (!code || kontaktIbans.includes(code.iban)) return null;
  return { kontaktIbans, geleseneIban: code.iban, fundstelle: null, ausGirocode: true };
}
