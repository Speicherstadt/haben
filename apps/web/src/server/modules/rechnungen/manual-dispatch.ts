import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import { MailError } from "../mail/index.ts";
import { lockOpen } from "./scheduled-mail.ts";

/*
 * Von Hand als versendet markiert (#4488): Die Rechnung ging mit einem anderen Mailprogramm, per Post oder persönlich zum
 * Kunden. Haben sendet dabei nichts und bucht nichts; die Rechnung gilt nur als beim Kunden.
 */

const dispatches = schema.manualDispatches;

export const manualDispatchSchema = z.object({
  invoiceId: z.uuid(),
  sentOn: z.iso.date(),
  channel: z.enum(dispatches.channel.enumValues),
  note: z.string().trim().max(200).default(""),
});

export type ManualDispatchInput = z.input<typeof manualDispatchSchema>;
export type ManualDispatch = Pick<typeof dispatches.$inferSelect, "sentOn" | "channel" | "note">;

/** Markiert die festgeschriebene Rechnung als versendet; eine bestehende Markierung wird ersetzt */
export async function markDispatched(actor: string, input: ManualDispatchInput, today: string): Promise<void> {
  const { invoiceId, sentOn, channel, note } = manualDispatchSchema.parse(input);
  if (sentOn > today) throw new MailError("Das Datum darf nicht in der Zukunft liegen.");
  await withActor(actor, async (tx) => {
    const [invoice] = await tx
      .select({ status: schema.invoices.status, kind: schema.invoices.kind })
      .from(schema.invoices)
      .where(eq(schema.invoices.id, invoiceId));
    if (!invoice) throw new MailError("Rechnung nicht gefunden.");
    if (invoice.status !== "final" || invoice.kind !== "rechnung") throw new MailError("Nur festgeschriebene Rechnungen lassen sich als versendet markieren.");
    // Sonst ginge die geplante E-Mail (#4062) trotzdem hinaus, und der Kunde bekäme die Rechnung doppelt
    if (await lockOpen(tx, { kind: "rechnung", id: invoiceId })) {
      throw new MailError("Für diese Rechnung steht noch eine geplante E-Mail aus. Nimm sie zuerst zurück.");
    }
    const values = { sentOn, channel, note: note || null };
    await tx
      .insert(dispatches)
      .values({ invoiceId, ...values })
      .onConflictDoUpdate({ target: dispatches.invoiceId, set: values });
  });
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
