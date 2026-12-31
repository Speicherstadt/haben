import { and, eq, sql } from "drizzle-orm";
import { advanceCheckpoint, batchFingerprint, knownMovement, type validateBatch } from "@haben/import";
import { inBloecken, ZEILEN_JE_BLOCK } from "../../db/in-bloecken.ts";
import { schema, type Tx } from "../../db/index.ts";
import { connectedRanges, otherRanges } from "./andere-importe.ts";
import type { StoreBatchInput } from "./import-batch.ts";
import type { Linked } from "./import-batch-plan.ts";

/* Lieferung des Importvertrags mit ihrem Abrufstand und ihren Quellenidentitäten festhalten (#306), Teil von `storeBatch`. */

type Validation = Extract<ReturnType<typeof validateBatch>, { ok: true }>;

/** Wohin die Lieferung gehört und was `storeBatch` davon schon gespeichert hat */
interface Gespeichert {
  sourceId: string;
  accountId: string;
  importId: string;
  linked: Linked[];
  /** Neu angelegte Umsätze je Dubletten-Hash */
  transactionIds: Map<string, string>;
  ambiguousReferences: string[];
}

/** Wie weit die Quelle mit dieser Lieferung lückenlos abgerufen ist */
async function abrufstand(tx: Tx, { batch, blocking, openFrom }: Validation, { sourceId, accountId, importId }: Gespeichert, coveredTo: string | undefined) {
  const parts = await tx
    .select()
    .from(schema.importBatches)
    .where(and(eq(schema.importBatches.sourceId, sourceId), eq(schema.importBatches.fetchId, batch.part.fetchId)));
  // max() übergeht Lieferungen ohne Stand; nach Sortierung kämen sie bei DESC zuerst
  const [latest] = await tx
    .select({ checkpoint: sql<string | null>`max(${schema.importBatches.checkpoint})::text` })
    .from(schema.importBatches)
    .where(eq(schema.importBatches.sourceId, sourceId));
  // Tage anderer Importe (Datei, FinTS, Abruf vor der Bindung) holt der Folgeabruf nicht noch einmal (`followUpStart`); sie
  // zählen als abgerufen, aber nur, soweit sie lückenlos an dieses Fenster anschließen
  const files = connectedRanges(batch.coverage, await otherRanges(tx, accountId, importId)).map((r, i) => ({
    coverage: r,
    part: { fetchId: `andere-${i}`, index: 0, last: true },
    blocking: 0,
    conflict: false,
  }));
  const checkpoint = latest?.checkpoint ?? undefined;
  return advanceCheckpoint(coveredTo && (!checkpoint || coveredTo > checkpoint) ? coveredTo : checkpoint, [
    ...parts.map((p) => ({
      coverage: { from: p.coverageFrom, to: p.coverageTo },
      part: { fetchId: p.fetchId, index: p.partIndex, last: p.partLast },
      blocking: p.blocking,
      ...(p.openFrom ? { openFrom: p.openFrom } : {}),
      conflict: false,
    })),
    { coverage: batch.coverage, part: batch.part, blocking, ...(openFrom ? { openFrom } : {}), conflict: false },
    ...files,
  ]);
}

/**
 * Lieferung, Abrufstand und Quellenidentitäten festhalten. Eine nachgeholte (`nachholen`) enthält nur einen Teil der Umsätze ihres
 * Zeitraums: Sie bekommt keinen Stand und lässt auch nichts offen, an beidem erkennen sie `standVorAbruf` (zahlungsdienstleister) und
 * `inHabenGefuehrt` (archiv).
 */
export async function recordBatch(
  tx: Tx,
  validation: Validation,
  gespeichert: Gespeichert,
  { coveredTo, nachholen }: Pick<StoreBatchInput, "coveredTo" | "nachholen">,
): Promise<{ checkpoint: string | undefined; complete: boolean; reason?: string }> {
  const { batch } = validation;
  const { sourceId, importId, linked, transactionIds, ambiguousReferences } = gespeichert;
  const progress = nachholen ? { checkpoint: undefined, complete: false } : await abrufstand(tx, validation, gespeichert, coveredTo);
  const [stored] = await tx
    .insert(schema.importBatches)
    .values({
      sourceId,
      idempotencyKey: batch.idempotencyKey,
      fetchId: batch.part.fetchId,
      partIndex: batch.part.index,
      partLast: batch.part.last,
      coverageFrom: batch.coverage.from,
      coverageTo: batch.coverage.to,
      blocking: nachholen ? 0 : validation.blocking,
      openFrom: nachholen ? null : (validation.openFrom ?? null),
      fingerprint: batchFingerprint(batch),
      ambiguousEntryReferences: ambiguousReferences.length > 0 ? ambiguousReferences : null,
      bankImportId: importId,
      checkpoint: progress.checkpoint ?? null,
      complete: progress.complete,
    })
    .returning({ id: schema.importBatches.id });
  await inBloecken(
    linked,
    (block) =>
      tx.insert(schema.importMovements).values(
        block.map(({ movement, hash, transactionId }) => ({
          sourceId,
          batchId: stored!.id,
          sourceEventId: movement.sourceEventId,
          component: movement.component,
          kind: movement.kind,
          bookingDate: movement.bookingDate,
          amount: movement.amount,
          currency: movement.currency,
          details: knownMovement(movement).details,
          refs: movement.references,
          transactionId: transactionId ?? transactionIds.get(hash!)!,
        })),
      ),
    ZEILEN_JE_BLOCK,
  );
  return progress;
}
