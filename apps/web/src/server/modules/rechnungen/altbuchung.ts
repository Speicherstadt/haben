import { advanceUsesPayments, gewinnermittlungAmTag } from "@haben/core";
import { and, eq } from "drizzle-orm";
import { formatDate } from "../../../lib/format.ts";
import { jahrFehler } from "../../../lib/jahre.ts";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { datumGesperrt, type openBooks } from "../buchhaltung/index.ts";
import { InvoiceError } from "./invoice-error.ts";

/*
 * Rechnungen mit vertipptem Jahr, die ältere Versionen noch buchten (12.11.1026 statt 2026). Was an einem solchen Alttag
 * steht, war in keiner Voranmeldung: Storno und Korrektur heben es dort auf, wo es steht. Am Tag des Stornos minderte es die
 * Steuer eines Zeitraums, in dem sie nie enthalten war. Was in einem richtigen Jahr steht, etwa die Steuer auf eine Zahlung
 * bei Ist, behält dagegen seinen Tag. Buchung, Umbuchungen, Quellen der Voranmeldung, ZM und Vorschau nehmen denselben Tag.
 */

type Invoice = typeof schema.invoices.$inferSelect;
type Books = Awaited<ReturnType<typeof openBooks>>;

/** Liegt der Tag außerhalb der Jahre, die Haben kennt? */
export const istAlttag = (tag: string): boolean => jahrFehler(tag) !== null;

/** Steht die Buchung des Belegs selbst schon in einem richtigen Jahr? Bis zu dieser Regel stand ein Storno immer an seinem Tag */
async function schonRichtigGebucht(q: Db | Tx, id: string): Promise<boolean> {
  const e = schema.journalEntries;
  const tage = await q
    .select({ date: e.date })
    .from(e)
    .where(and(eq(e.sourceType, "invoice"), eq(e.sourceId, id)));
  return tage.some(({ date }) => !istAlttag(date));
}

/** Der Tag, an dem ein Storno oder eine Korrektur zählt: der Alttag der Rechnung davor (`tagDavor`), sonst der eigene */
export async function tagDerMinderung(q: Db | Tx, beleg: Pick<Invoice, "id" | "issueDate">, tagDavor: string): Promise<string> {
  return istAlttag(tagDavor) && !(await schonRichtigGebucht(q, beleg.id)) ? tagDavor : beleg.issueDate;
}

/** Warum sich am Alttag nichts aufheben lässt, etwa nach einem Wechsel des Kontenrahmens; sonst null */
export async function alttagProblem(q: Db | Tx, books: Books, tag: string): Promise<string | null> {
  const gesperrt = await datumGesperrt(q, books, tag, true);
  return (
    gesperrt &&
    `Die Rechnung steht am vertippten Tag ${formatDate(tag)}, und dort lässt sie sich nicht mehr aufheben: ${gesperrt} Mit heutigem Datum minderte die Gegenbuchung Umsatzsteuer oder Erlöse, die in diesem Jahr nie enthalten waren.`
  );
}

/**
 * Buchungstag eines Belegs, dessen Rechnung am Alttag steht. Lässt sich dort nicht buchen, bleibt der Tag des Belegs, wenn seine
 * Buchung nichts mindert: bei der EÜR ohne Umsatzsteuer nach Rechnung (Ist, Kleinunternehmer) zählen erst die Zahlungen. Sonst
 * lehnt Haben ab, statt eine nie gemeldete Steuer abzuziehen.
 */
export async function buchungstagAmAlttag(
  q: Db | Tx,
  books: Books,
  invoice: Pick<Invoice, "issueDate" | "taxTreatment">,
  alttag: string,
  zahlungenMelden: boolean,
): Promise<string> {
  const problem = await alttagProblem(q, books, alttag);
  if (!problem) return alttag;
  const nachZahlung = invoice.taxTreatment === "kleinunternehmer" || (advanceUsesPayments(invoice.taxTreatment) && zahlungenMelden);
  if (nachZahlung && gewinnermittlungAmTag(books, invoice.issueDate) === "euer") return invoice.issueDate;
  throw new InvoiceError(problem);
}
