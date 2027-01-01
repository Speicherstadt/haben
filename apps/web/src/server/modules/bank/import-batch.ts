import { and, arrayOverlaps, eq, inArray } from "drizzle-orm";
import {
  classifyBatch,
  classifyMovements,
  eventKeyOf,
  type ImportBatch,
  type ImportMovement,
  istBankgutschriftBewegung,
  type KnownMovement,
  LAUFENDE_REFERENZ,
  movementKey,
  parseDate,
  type ParsedStatement,
  type ParsedTransaction,
  type SourceBinding,
  validateBatch,
  withDedupHashes,
} from "@haben/import";
import { inBloecken } from "../../db/in-bloecken.ts";
import { schema, type Tx } from "../../db/index.ts";
import { keineExterneQuelle } from "./abruf-bindung.ts";
import { cutoverFor } from "./andere-importe.ts";
import { type ImportResult, insertStatement, prepareStatement, statementResult } from "./statement-import.ts";
import { BankError } from "./bank-error.ts";
import { paypalDateiabgleich, paypalVerdachtSpeichern } from "./paypal-dateiabgleich.ts";
import { recordDuplicateCandidates } from "./duplicate-scan.ts";
import { planRows } from "./import-batch-plan.ts";
import { recordBatch } from "./import-batch-stand.ts";
import { lockImportObservations, recordImportObservations } from "./import-observations.ts";

/*
 * Schritt 3 aus #306: Eine Lieferung des Importvertrags speichern. Bewegungen erkennt Haben an ihrer Quellenidentität
 * (`import_movements`), nicht am Inhalt; `bank_transactions` bleibt, wie es ist, und bekommt weiter einen Dubletten-Hash,
 * damit Datei-Importe die Umsätze erkennen. Mit einer ungültigen Lieferung oder einem Konflikt speichert Haben nichts.
 *
 * Alias (in #306 abgestimmt): Umsätze, die vor der Quellenbindung importiert wurden, kennt `import_movements` nicht.
 * Eine neue Bewegung mit demselben Dubletten-Hash wird mit so einer Zeile verbunden statt neu angelegt, wie es der
 * bisherige Weg getan hätte. Mit Zeilen, die nach der Bindung kamen, gleicht Haben nie über den Inhalt ab.
 */

export { freeHash } from "./import-batch-plan.ts";

/**
 * Schlüssel einer Bewegung unter ihren Umsätzen: die Kennung des Ereignisses, bei einer anderen Komponente als dem
 * Hauptbetrag mit "#<Komponente>" (etwa die Gebühr einer Zahlung von Stripe). `eventOf` eines Adapters liefert zu
 * einem Umsatz denselben Schlüssel; ohne ihn überschriebe die Gebühr den Hauptbetrag desselben Ereignisses.
 */
export const eventKey = eventKeyOf;

export interface StoreBatchInput {
  batch: ImportBatch;
  binding: Omit<SourceBinding, "cutoverDate" | "vorStichtag">;
  /** Derselbe Abruf als Kontoauszug: Zeitraum, Salden und Warnungen fürs Importprotokoll, Umsätze in Lieferreihenfolge */
  statement: ParsedStatement;
  /**
   * Ereignis zu einem Umsatz des Auszugs (`eventKeyOf`: bei einer anderen Komponente als `main` mit ihr dahinter); ohne stabile
   * Kennung undefined, dann erkennt Haben ihn wie bisher am Inhalt
   */
  eventOf: (t: ParsedTransaction) => string | undefined;
  /** Prüfkennungen von Enable-Banking-Zeilen mit mehrdeutiger oder laufender Referenz; nie als Quellenidentität speichern. */
  fallbackEvents?: ReadonlySet<string>;
  source: { filename: string; sha256: string };
  /** Bis hierhin ist die Quelle auch durch Abrufe ohne Lieferung vollständig abgerufen (#4137): Tage bis dahin sind keine Lücke */
  coveredTo?: string;
  /** „Umsätze abrufen ab“ des Kontos; vor diesem Tag beginnt der Stichtag einer neuen Bindung nie */
  fetchFrom?: string;
  /**
   * Nur diese Umsätze eines Zeitraums nachholen (#2504): Für sie gilt der Stichtag nicht, und der Abrufstand der Quelle bleibt. Setzt
   * nur `bankgutschriftenSpeichern` (paypal-nachholen.ts), das vorher auslässt, was schon da ist.
   */
  nachholen?: "bankgutschriften";
}

export interface BatchResult extends ImportResult {
  /** Bis einschließlich diesem Tag vollständig abgerufen */
  checkpoint: string | undefined;
  complete: boolean;
  /** Warum der Zeitraum offen bleibt */
  reason?: string;
  /** Dieselbe Lieferung kam schon; Haben hat nichts neu gespeichert */
  replay: boolean;
}

/**
 * Konflikt mit schon übernommenen Bewegungen (#306, 3b). Trägt sie samt der zuerst übernommenen Bewegung, damit
 * `recordRefusedBatch` genau diese festhält; bei jedem anderen Grund der Ablehnung gibt es keinen Konflikt.
 */
export class MovementConflictError extends BankError {
  readonly conflicts: { movementId: string; movement: ImportMovement }[];

  constructor(message: string, conflicts: { movementId: string; movement: ImportMovement }[]) {
    super(message);
    this.conflicts = conflicts;
  }
}

/**
 * Quellenbindung zur Kennung; fehlt sie, wird sie für dieses Konto mit ihrem Stichtag angelegt. Gehört sie zu einem anderen
 * Konto, Fehler.
 */
async function sourceFor(tx: Tx, binding: StoreBatchInput["binding"], accountId: string, cutover: () => Promise<string>, beforeInsert: () => Promise<void>) {
  const where = and(eq(schema.importSources.provider, binding.provider), eq(schema.importSources.externalAccountId, binding.externalAccountId));
  const [existing] = await tx.select().from(schema.importSources).where(where);
  if (existing) {
    if (existing.bankAccountId !== accountId) throw new BankError("Die Quelle des Abrufs ist schon mit einem anderen Konto verbunden.");
    return existing;
  }
  // Ein Konto, eine Quelle: auch wenn die externe Quelle vor dem Verbinden des Abrufs freigegeben wurde
  await keineExterneQuelle(tx, [accountId]);
  await beforeInsert();
  // Parallel angelegt: der eindeutige Index hält die zweite Bindung ab, dann gilt die erste
  await tx
    .insert(schema.importSources)
    .values({
      bankAccountId: accountId,
      provider: binding.provider,
      externalAccountId: binding.externalAccountId,
      accountKind: binding.accountKind,
      cutoverDate: await cutover(),
    })
    .onConflictDoNothing();
  const [created] = await tx.select().from(schema.importSources).where(where);
  if (created!.bankAccountId !== accountId) throw new BankError("Die Quelle des Abrufs ist schon mit einem anderen Konto verbunden.");
  return created!;
}

/**
 * Schon übernommene Bewegungen der Lieferung, je `movementKey`: zuerst der übernommene Kern, danach die nach einem Konflikt
 * geklärten (`import_resolutions`, #306 3b); dazu die Kennung der übernommenen Bewegung, auf die sich ein Konflikt bezieht.
 */
export async function knownMovements(tx: Tx, source: { id: string }, binding: StoreBatchInput["binding"], movements: ImportMovement[]) {
  const ids = [...new Set(movements.map((m) => m.sourceEventId))];
  const ausQuelle = (block: string[]) => and(eq(schema.importMovements.sourceId, source.id), inArray(schema.importMovements.sourceEventId, block));
  const rows = await inBloecken(ids, (block) => tx.select().from(schema.importMovements).where(ausQuelle(block)));
  // Alle Klärungen einer Bewegung stehen im selben Block, ihre Reihenfolge bleibt also
  const resolved = await inBloecken(ids, (block) =>
    tx
      .select({ movementId: schema.importConflicts.movementId, conflict: schema.importConflicts, transactionId: schema.importResolutions.transactionId })
      .from(schema.importConflicts)
      .innerJoin(schema.importResolutions, eq(schema.importResolutions.conflictId, schema.importConflicts.id))
      .innerJoin(schema.importMovements, eq(schema.importMovements.id, schema.importConflicts.movementId))
      .where(ausQuelle(block))
      .orderBy(schema.importResolutions.createdAt),
  );
  const core = (r: { amount: number; currency: string; bookingDate: string; kind: string; details: string }): KnownMovement => ({
    core: { amount: r.amount as ImportMovement["amount"], currency: r.currency, bookingDate: r.bookingDate, kind: r.kind as ImportMovement["kind"] },
    details: r.details,
  });
  const known = new Map<string, KnownMovement[]>();
  const origins = new Map<string, (string | null)[]>();
  const movementIds = new Map<string, string>();
  for (const r of rows) {
    const key = movementKey(binding, { sourceEventId: r.sourceEventId, component: r.component });
    known.set(key, [core(r)]);
    origins.set(key, [r.transactionId]);
    movementIds.set(key, r.id);
  }
  const keyOf = new Map(rows.map((r) => [r.id, movementKey(binding, { sourceEventId: r.sourceEventId, component: r.component })]));
  for (const r of resolved) {
    const key = keyOf.get(r.movementId)!;
    known.get(key)?.push(core(r.conflict));
    origins.get(key)?.push(r.transactionId);
  }
  const observedIds = movements.flatMap((m) => {
    const key = movementKey(binding, m);
    const found = known
      .get(key)
      ?.findIndex(({ core: c }) => c.amount === m.amount && c.currency === m.currency && c.bookingDate === m.bookingDate && c.kind === m.kind);
    const id = found === undefined ? undefined : origins.get(key)?.[found];
    return id ? [id] : [];
  });
  return { known, movementIds, observedIds };
}

/** Bisheriges Ergebnis einer wiederholten Lieferung, ohne etwas neu zu speichern */
async function replayResult(tx: Tx, account: { id: string; name: string }, previous: typeof schema.importBatches.$inferSelect): Promise<BatchResult> {
  const [imported] = await tx.select().from(schema.bankImports).where(eq(schema.bankImports.id, previous.bankImportId));
  return {
    accountId: account.id,
    accountName: account.name,
    added: 0,
    skipped: (imported?.added ?? 0) + (imported?.skipped ?? 0),
    periodFrom: imported?.periodFrom ?? null,
    periodTo: imported?.periodTo ?? null,
    warnings: imported?.warnings ?? [],
    gap: null,
    quelle: null,
    checkpoint: previous.checkpoint ?? undefined,
    complete: previous.complete,
    replay: true,
  };
}

/** Eine bereits belegte Mehrdeutigkeit gilt auch beim späteren Einzelabruf derselben Quelle. */
async function fallbackFor(tx: Tx, sourceId: string, input: StoreBatchInput, batch: ImportBatch) {
  const events = new Set(input.fallbackEvents);
  const labels = new Map(batch.movements.filter((m) => events.has(m.sourceEventId)).map((m) => [m.sourceEventId, m.references?.providerReference]));
  const observed = [...new Set([...labels.values()].filter((ref): ref is string => ref !== undefined))].sort();
  const references = [...new Set(batch.movements.filter((m) => !events.has(m.sourceEventId)).map((m) => m.sourceEventId))];
  if (batch.provider === "enablebanking" && references.length > 0) {
    const previous = await tx
      .select({ refs: schema.importBatches.ambiguousEntryReferences })
      .from(schema.importBatches)
      .where(and(eq(schema.importBatches.sourceId, sourceId), arrayOverlaps(schema.importBatches.ambiguousEntryReferences, references)));
    const earlier = new Set(previous.flatMap(({ refs }) => refs ?? []));
    for (const ref of references) if (earlier.has(ref)) events.add(ref);
  }
  return { events, labels, observed };
}

/** Vor dem Anlegen der Quellenbindung: Umsätze sperren, die schon vor ihr da waren und die der Abruf wiedererkennen könnte */
async function vorErsterBindung(tx: Tx, accountId: string, { statement, binding, nachholen }: StoreBatchInput) {
  // Das Nachholen setzte sonst einen Stichtag, der sich nie mehr ändern lässt, auf den Anfang seines Zeitraums
  if (nachholen) throw new BankError("Nachholen geht erst nach einem gelungenen Abruf, der Umsätze übernommen hat.");
  // Beim ersten Vertragsabruf wird die Quellenbindung selbst auditiert. Mögliche alte Umsätze vorher sperren; PayPal
  // erkennt sie an der Kennung, auch an einem anderen Buchungstag.
  const days = [...new Set(statement.transactions.map((row) => row.bookingDate).filter((day) => parseDate(day) === day))];
  const paypal = binding.provider === "paypal" ? [...(await paypalDateiabgleich(tx, accountId, statement.transactions, "abruf")).values()] : [];
  await lockImportObservations(tx, accountId, days, { alsoLock: paypal.flat() });
}

/** Die Lieferung nach dem Importvertrag, mit dem Stichtag der Quelle; beim Nachholen gilt er für Bankgutschriften nicht (#2504) */
function gepruefteLieferung({ batch, binding, nachholen }: StoreBatchInput, cutoverDate: string | null) {
  const validation = validateBatch(batch, {
    ...binding,
    ...(cutoverDate ? { cutoverDate } : {}),
    ...(nachholen ? { vorStichtag: istBankgutschriftBewegung } : {}),
  });
  if (!validation.ok) throw new BankError(`Abruf nach dem Importvertrag abgelehnt: ${validation.problems.join(" ")}`);
  return validation;
}

/**
 * Speichert eine Lieferung unter der Sperre des Kontos. Neue Bewegungen werden Umsätze, bekannte übersprungen, Umsätze
 * ohne stabile Kennung wie bisher über den Inhalt erkannt. Danach rückt der Abrufstand der Quelle vor.
 */
export async function storeBatch(tx: Tx, input: StoreBatchInput, accountId: string | null): Promise<BatchResult> {
  const { statement, binding } = input;
  const { account, continuity } = await prepareStatement(tx, statement, input.source.filename, accountId);
  const windowFrom = statement.periodFrom ?? input.batch.coverage.from;
  const fromEnableBanking = statement.format === "enablebanking";
  const source = await sourceFor(
    tx,
    binding,
    account.id,
    () => cutoverFor(tx, account.id, windowFrom, input.fetchFrom, statement.format === "vivid" ? "vivid" : "enablebanking"),
    () => vorErsterBindung(tx, account.id, input),
  );
  const validation = gepruefteLieferung(input, source.cutoverDate);
  const { batch } = validation;

  const [previous] = await tx
    .select()
    .from(schema.importBatches)
    .where(and(eq(schema.importBatches.sourceId, source.id), eq(schema.importBatches.idempotencyKey, batch.idempotencyKey)));
  const repeated = classifyBatch(previous, batch);
  if (repeated.outcome === "replay") return replayResult(tx, account, previous!);
  if (repeated.outcome === "conflict") throw new BankError(repeated.message);

  const ambiguity = await fallbackFor(tx, source.id, input, batch);
  const stable = validation.accepted.filter((m) => !ambiguity.events.has(m.sourceEventId));
  const { known, movementIds, observedIds } = await knownMovements(tx, source, binding, stable);
  const { results, conflicts } = classifyMovements(known, binding, stable);
  if (conflicts.length > 0)
    throw new MovementConflictError(
      `Konflikt mit schon übernommenen Umsätzen: ${conflicts.join(" ")}`,
      results.filter((r) => r.outcome === "conflict").map((r) => ({ movementId: movementIds.get(r.key)!, movement: r.movement })),
    );
  const fresh = new Map(results.filter((r) => r.outcome === "new").map((r) => [eventKey(r.movement), r.movement]));

  // Umsätze in Lieferreihenfolge, damit die Hashes zu denen passen, die der bisherige Weg vergeben hat
  const rows = withDedupHashes(statement.transactions);
  const fallback = fromEnableBanking
    ? {
        events: ambiguity.events,
        accepted: new Set(validation.accepted.filter((m) => ambiguity.events.has(m.sourceEventId)).map((m) => m.sourceEventId)),
        stableIds: observedIds,
        laufend: {
          sourceId: source.id,
          movements: new Map(
            validation.accepted.filter((m) => LAUFENDE_REFERENZ.test(ambiguity.labels.get(m.sourceEventId) ?? "")).map((m) => [m.sourceEventId, m]),
          ),
        },
      }
    : undefined;
  const {
    insert,
    linked,
    fileDays,
    observedHashes,
    observedIds: weitere,
    paypalMatches,
  } = await planRows(tx, account.id, source, rows, fresh, input.eventOf, statement.periodFrom, fallback);
  const linkedIds = linked.flatMap((row) => (row.transactionId ? [row.transactionId] : []));
  const scanDays = fromEnableBanking ? [...new Set(insert.map((row) => row.bookingDate))] : [];
  const observed = await lockImportObservations(tx, account.id, scanDays, {
    ids: fromEnableBanking || source.provider === "paypal" ? [...observedIds, ...linkedIds, ...weitere] : [],
    hashes: fromEnableBanking ? observedHashes : [],
    alsoLock: [...linkedIds, ...[...paypalMatches.values()].flat()],
  });
  // Hinweise der Lieferung ins Importprotokoll (bank_imports.warnings), damit sie auch nach dem nächtlichen Abruf zu sehen sind
  const hints = [
    ...validation.hints,
    ...validation.rejected.map((r) => `${ambiguity.labels.get(r.sourceEventId) ?? r.sourceEventId}: ${r.reason}`),
    ...fileDays,
  ];
  const logged = { ...statement, warnings: [...statement.warnings, ...hints] };
  const { importId, transactionIds } = await insertStatement(tx, account.id, logged, input.source, insert, rows.length - insert.length);
  const gespeichert = { sourceId: source.id, accountId: account.id, importId, linked, transactionIds, ambiguousReferences: ambiguity.observed };
  const progress = await recordBatch(tx, validation, gespeichert, input);
  for (const [hash, originals] of paypalMatches) {
    const id = transactionIds.get(hash);
    if (id) await paypalVerdachtSpeichern(tx, id, originals);
  }
  await recordImportObservations(tx, importId, observed);
  if (scanDays.length > 0) {
    await recordDuplicateCandidates(tx, account.id, scanDays, new Set(transactionIds.values()));
  }

  const result = await statementResult(tx, account, logged, continuity, insert.length, rows);
  return {
    ...result,
    checkpoint: progress.checkpoint,
    complete: progress.complete,
    ...(progress.reason ? { reason: progress.reason } : {}),
    replay: false,
  };
}
