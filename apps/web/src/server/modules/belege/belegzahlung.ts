import { belegZahlungPosting, type PostingLine, type TaxCode } from "@haben/core";
import { and, asc, eq, isNull } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import { post, type openBooks } from "../buchhaltung/index.ts";
import type { Document } from "./documents.ts";

/*
 * Zahlung eines bar oder privat bezahlten Belegs als eigene Buchung (#2147). Entsteht die Steuer vor dem Belegdatum (§ 13b,
 * Erwerb), bucht Haben den Beleg zu diesem Tag gegen Verbindlichkeiten wie einen über die Bank bezahlten; die Zahlung
 * folgt zum Belegdatum: Verbindlichkeiten an Kasse bzw. Privateinlage. So bleiben Kassenbuch und Abfluss in der EÜR
 * (§ 11 Abs. 2 EStG) beim Tag der Zahlung. Herkunft „belegzahlung“, Quelle ist der Beleg, wie „freigabe“ (#693).
 */

type Books = Awaited<ReturnType<typeof openBooks>>;

/** Getrennt buchen: bar oder privat bezahlt und zu einem früheren Tag als dem Belegdatum gebucht */
export function zahlungGetrennt(doc: Pick<Document, "payment" | "documentDate">, buchungstag: string): doc is typeof doc & { payment: "privat" | "kasse" } {
  return doc.payment !== "bank" && buchungstag !== doc.documentDate;
}

/**
 * Mit DATEV-Personenkonten (ab dem Jahr des Belegdatums) stünden Beleg und Zahlung auf Verbindlichkeiten; ohne Lieferanten
 * aus den Kontakten lehnt der Export solche Buchungen ab (docs/auswertungen.md, „Fehlt der Kontakt, kein Stapel“). Dann
 * bleibt es bei der einen Buchung zum Belegdatum wie vor #2147.
 */
export function ohneKreditor(
  doc: Pick<Document, "payment" | "supplierContactId" | "documentDate">,
  company: { datevPersonenkontenAb: number | null },
): boolean {
  const ab = company.datevPersonenkontenAb;
  return doc.payment !== "bank" && !doc.supplierContactId && ab !== null && Number(doc.documentDate!.slice(0, 4)) >= ab;
}

/** Bucht die Zahlung zum Belegdatum; gibt die Buchung zurück, an der die Zeile im Kassenbuch hängt */
export async function belegZahlungBuchen(
  tx: Tx,
  books: Books,
  doc: Pick<Document, "id" | "documentDate" | "invoiceNumber" | "filename" | "supplierName"> & { payment: "privat" | "kasse" },
  betrag: number,
  /** GbR: Gesellschafter der Privateinlage (#2540) */
  gbrPartnerNumber: number | null = null,
): Promise<string> {
  return post(tx, books, {
    date: doc.documentDate!,
    description: `${doc.payment === "kasse" ? "Bar bezahlt" : "Privat bezahlt"}: Beleg ${doc.invoiceNumber || doc.filename} · ${doc.supplierName}`,
    sourceType: "belegzahlung",
    sourceId: doc.id,
    gbrPartnerNumber,
    lines: belegZahlungPosting(betrag, doc.payment, books.kontenrahmen, books.rechtsform),
  });
}

/**
 * Storno der Zahlung mit dem Storno des Belegs: Gegenbuchung mit getauschten Seiten, nie vor der Zahlung selbst. Gibt die
 * Gegenbuchung zurück, an der die Gegenzeile im Kassenbuch hängt; null ohne getrennte Zahlung.
 */
export async function belegZahlungStornieren(tx: Tx, books: Books, documentId: string, date: string): Promise<string | null> {
  const e = schema.journalEntries;
  const [zahlung] = await tx
    .select()
    .from(e)
    .where(and(eq(e.sourceType, "belegzahlung"), eq(e.sourceId, documentId), isNull(e.reversesId)));
  if (!zahlung) return null;
  const zeilen = await tx
    .select({
      account: schema.journalLines.account,
      debit: schema.journalLines.debit,
      credit: schema.journalLines.credit,
      taxCode: schema.journalLines.taxCode,
    })
    .from(schema.journalLines)
    .where(eq(schema.journalLines.entryId, zahlung.id))
    .orderBy(asc(schema.journalLines.id));
  const lines: PostingLine[] = zeilen.map((l) => ({ account: l.account, debit: l.credit, credit: l.debit, taxCode: l.taxCode as TaxCode | null }));
  return post(tx, books, {
    date: date.localeCompare(zahlung.date) < 0 ? zahlung.date : date,
    description: `Storno: ${zahlung.description}`,
    sourceType: "belegzahlung",
    sourceId: documentId,
    reversesId: zahlung.id,
    lines,
  });
}
