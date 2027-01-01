import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { MailError } from "../mail/index.ts";
import { lockOpen } from "./scheduled-mail.ts";
import { versandDatumSchema } from "./versand-datum.ts";

/*
 * Von Hand als versendet markiert (#4488): Die Rechnung ging mit einem anderen Mailprogramm, per Post oder persönlich zum
 * Kunden. Haben sendet dabei nichts und bucht nichts; die Rechnung gilt nur als beim Kunden.
 */

const dispatches = schema.manualDispatches;

export const manualDispatchSchema = z.object({
  invoiceId: z.uuid(),
  sentOn: versandDatumSchema,
  channel: z.enum(dispatches.channel.enumValues),
  note: z.string().trim().max(200).default(""),
});

/**
 * Eine über die REST-API gemeldete E-Mail oder Übergabe (#4536), auch an einem Eintrag unter „Zu übernehmen“; ohne Weg war es
 * eine E-Mail
 */
export const versandMeldungSchema = manualDispatchSchema.pick({ sentOn: true }).extend({ sentChannel: manualDispatchSchema.shape.channel.default("email") });

export type VersandMeldung = z.output<typeof versandMeldungSchema>;

/** Warum sich nicht markieren lässt; die REST-API macht daraus den Status */
export class MarkierungError extends MailError {
  readonly code: "not_found" | "conflict" | "unprocessable";
  constructor(code: MarkierungError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

export type ManualDispatchInput = z.input<typeof manualDispatchSchema>;
export type ManualDispatch = Pick<typeof dispatches.$inferSelect, "sentOn" | "channel" | "note">;

/** Markiert die festgeschriebene Rechnung als versendet; eine bestehende Markierung wird ersetzt */
export async function markDispatched(actor: string, input: ManualDispatchInput, today: string): Promise<void> {
  const { invoiceId, sentOn, channel, note } = manualDispatchSchema.parse(input);
  if (sentOn > today) throw new MailError("Das Datum darf nicht in der Zukunft liegen.");
  await withActor(actor, async (tx) => {
    const [invoice] = await tx
      .select({ status: schema.invoices.status, kind: schema.invoices.kind, umzug: schema.invoices.lexofficeVoucherId })
      .from(schema.invoices)
      .where(eq(schema.invoices.id, invoiceId));
    if (!invoice) throw new MarkierungError("not_found", "Rechnung nicht gefunden.");
    const nurFestgeschrieben = "Nur festgeschriebene Rechnungen lassen sich als versendet markieren.";
    if (invoice.status !== "final") throw new MarkierungError("conflict", nurFestgeschrieben);
    if (invoice.kind !== "rechnung") throw new MarkierungError("unprocessable", nurFestgeschrieben);
    // Sie ging vor dem Umzug aus dem alten Programm hinaus (#4555)
    if (invoice.umzug) throw new MarkierungError("unprocessable", "Beim Umzug übernommene Rechnungen lassen sich nicht als versendet markieren.");
    // Sonst ginge die geplante E-Mail (#4062) trotzdem hinaus, und der Kunde bekäme die Rechnung doppelt
    // lockOpen wirft, solange gesendet wird oder der Versand ungeklärt ist: für die REST-API auch ein Konflikt
    const geplant = await lockOpen(tx, { kind: "rechnung", id: invoiceId }).catch((error) => {
      throw error instanceof MailError ? new MarkierungError("conflict", error.message) : error;
    });
    if (geplant) {
      throw new MarkierungError("conflict", "Für diese Rechnung steht noch eine geplante E-Mail aus. Nimm sie zuerst zurück.");
    }
    const values = { sentOn, channel, note: note || null };
    await tx
      .insert(dispatches)
      .values({ invoiceId, ...values })
      .onConflictDoUpdate({ target: dispatches.invoiceId, set: values });
  });
}

/**
 * Beim Übernehmen einer wartenden Datei, in der Transaktion, die bucht: die gemeldete Markierung an der neuen Rechnung.
 * Storno und Korrektur bekommen keine, eine Rechnung mit offener geplanter E-Mail auch nicht.
 */
export async function meldungMarkieren(tx: Tx, invoiceId: string, angaben: Record<string, unknown> | null): Promise<void> {
  if (!angaben?.sentOn) return;
  const { sentOn, sentChannel } = versandMeldungSchema.parse(angaben);
  const [invoice] = await tx.select({ kind: schema.invoices.kind }).from(schema.invoices).where(eq(schema.invoices.id, invoiceId));
  if (invoice?.kind !== "rechnung") return;
  // Wie in markDispatched. Hier ohne Fehler: Das Einliefern und das Übernehmen gelingen trotzdem, nur unmarkiert
  const geplant = await lockOpen(tx, { kind: "rechnung", id: invoiceId }).catch((error) => {
    // lockOpen wirft, solange gesendet wird oder der Versand ungeklärt ist
    if (error instanceof MailError) return true;
    throw error;
  });
  if (geplant) return;
  await tx.insert(dispatches).values({ invoiceId, sentOn, channel: sentChannel }).onConflictDoNothing({ target: dispatches.invoiceId });
}

/** Aufheben geht jederzeit, auf der Markierung baut nichts auf; ohne Markierung geschieht nichts */
export async function unmarkDispatched(actor: string, invoiceId: string): Promise<void> {
  await withActor(actor, async (tx) => {
    await tx.delete(dispatches).where(eq(dispatches.invoiceId, invoiceId));
  });
}

/** Die Markierungen je Rechnung, für die Liste und die Seite der Rechnung */
export async function manualDispatchesFor(invoiceIds: string[]): Promise<Map<string, ManualDispatch>> {
  if (invoiceIds.length === 0) return new Map();
  const rows = await db
    .select({ invoiceId: dispatches.invoiceId, sentOn: dispatches.sentOn, channel: dispatches.channel, note: dispatches.note })
    .from(dispatches)
    .where(inArray(dispatches.invoiceId, invoiceIds));
  return new Map(rows.map(({ invoiceId, ...dispatch }) => [invoiceId, dispatch]));
}
