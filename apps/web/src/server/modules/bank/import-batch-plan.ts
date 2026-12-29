import { type ImportMovement, type ParsedTransaction, transactionHash } from "@haben/import";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { inBloecken } from "../../db/in-bloecken.ts";
import { schema, type Tx } from "../../db/index.ts";
import { otherImports } from "./andere-importe.ts";
import { dateiKennung, gruppiert, type Laufend, mitDateienPaaren, schonMitDatei, vorkommenVerteilen } from "./laufende-referenz.ts";
import { knownHashes } from "./statement-import.ts";
import { paypalDateiabgleich, paypalAbrufBereitsVorhanden } from "./paypal-dateiabgleich.ts";

type Row = ParsedTransaction & { dedupHash: string };

/** Erstes freies Vorkommen des Dubletten-Hashes, damit ein neuer gleichartiger Umsatz den Index nicht verletzt */
export async function freeHash(tx: Tx, accountId: string, row: Row, taken: Set<string>): Promise<string> {
  for (let start = 0; ; start += 20) {
    const candidates = Array.from({ length: 20 }, (_, i) => transactionHash(row, start + i));
    const known = await knownHashes(tx, accountId, candidates);
    const free = candidates.find((h) => !known.has(h) && !taken.has(h));
    if (free) return free;
  }
}

/** Umsätze vor der Bindung mit diesem Hash, die noch keiner Bewegung gehören */
async function aliasCandidates(tx: Tx, accountId: string, source: { createdAt: Date }, hashes: string[]): Promise<Map<string, string>> {
  const rows = await inBloecken(hashes, (block) =>
    tx
      .select({ id: schema.bankTransactions.id, hash: schema.bankTransactions.dedupHash })
      .from(schema.bankTransactions)
      .where(
        and(
          eq(schema.bankTransactions.bankAccountId, accountId),
          inArray(schema.bankTransactions.dedupHash, block),
          lt(schema.bankTransactions.createdAt, source.createdAt),
          sql`not exists (select 1 from import_movements m where m.transaction_id = ${schema.bankTransactions.id})`,
        ),
      ),
  );
  return new Map(rows.map((r) => [r.hash, r.id]));
}

export type Linked = { movement: ImportMovement; hash?: string; transactionId?: string };

/** Die ersten `anzahl` Vorkommen des Inhalts, die in dieser Lieferung noch nicht vergeben sind */
function freieVorkommen(row: Row, anzahl: number, taken: ReadonlySet<string>): string[] {
  const geprueft: string[] = [];
  const frei: string[] = [];
  while (frei.length < anzahl) {
    const hash = transactionHash(row, geprueft.length);
    geprueft.push(hash);
    if (!taken.has(hash)) frei.push(hash);
  }
  return frei;
}

/** Bereits per Referenz erkannte Zahlungen verbrauchen kein Vorkommen für eine zweite, gleichartige Zahlung. */
async function planFallbackRows(
  tx: Tx,
  accountId: string,
  rows: Row[],
  stableIds: string[],
  taken: Set<string>,
  gespeichert: ReadonlyMap<string, string[]>,
  mitNummer: (row: Row) => boolean,
) {
  if (rows.length === 0) return { rows: [], observed: [] };
  const stable = await inBloecken([...new Set(stableIds)], (block) =>
    tx
      .select({ hash: schema.bankTransactions.dedupHash })
      .from(schema.bankTransactions)
      .where(and(eq(schema.bankTransactions.bankAccountId, accountId), inArray(schema.bankTransactions.id, block))),
  );
  for (const { hash } of stable) taken.add(hash);
  const gruppen = [...gruppiert(rows, (row) => transactionHash(row, 0))].map(([inhalt, gruppe]) => {
    const vorhanden = (gespeichert.get(inhalt) ?? []).filter((hash) => !taken.has(hash));
    // So viele freie Vorkommen, dass auch neben den gespeicherten für jede Zeile eines bleibt
    return { gruppe, hashes: [...new Set([...vorhanden, ...freieVorkommen(gruppe[0]!, gruppe.length + vorhanden.length, taken)])] };
  });
  const stored = await inBloecken(
    gruppen.flatMap(({ hashes }) => hashes),
    (block) =>
      tx
        .select({ hash: schema.bankTransactions.dedupHash, name: schema.bankTransactions.counterpartyName })
        .from(schema.bankTransactions)
        .where(and(eq(schema.bankTransactions.bankAccountId, accountId), inArray(schema.bankTransactions.dedupHash, block))),
  );
  const known = new Map(stored.map(({ hash, name }) => [hash, name]));
  // Nur Zeilen mit laufender Nummer gleicht Haben danach noch mit Dateien ab, die übrigen brauchen den gespeicherten Umsatz
  const ohneNummerZuerst = (gruppe: Row[]) => [...gruppe.filter((row) => !mitNummer(row)), ...gruppe.filter(mitNummer)];
  const verteilt = new Map(gruppen.flatMap(({ gruppe, hashes }) => [...vorkommenVerteilen(ohneNummerZuerst(gruppe), hashes, known)]));
  const candidates = rows.map((row) => ({ ...row, dedupHash: verteilt.get(row)! }));
  return { rows: candidates.filter((row) => !known.has(row.dedupHash)), observed: candidates.filter((row) => known.has(row.dedupHash)) };
}

/**
 * Welche Umsätze eines Abrufs über Tag und Betrag mit Dateiumsätzen abgeglichen werden: bei Bankabrufen auch Tage im Fenster
 * (#2413), bei Zahlungsdienstleistern nur Tage davor; ihre Dubletten klärt der Nutzer als Verdachtspaar.
 */
function dateiAbgleichbar(provider: string, windowFrom: string | undefined): (m: ImportMovement) => boolean {
  const bankAbruf = provider === "enablebanking" || provider === "vivid";
  return (m) => bankAbruf || (windowFrom !== undefined && m.bookingDate < windowFrom);
}

const mitDateiVerbunden = (tag: string) => `Buchungstag ${tag}, mit dem Umsatz gleichen Tags und Betrags aus Datei oder FinTS verbunden, nicht neu angelegt.`;

type Fallback = {
  events: ReadonlySet<string>;
  accepted: ReadonlySet<string>;
  stableIds: string[];
  laufend?: Laufend;
};

type Plan = {
  insert: Row[];
  linked: Linked[];
  fileDays: string[];
  observedHashes: Row[];
  /** Schon gespeicherte Umsätze, die weder am Hash noch an ihrer Quellenidentität erkannt wurden */
  observedIds: string[];
};

/**
 * Zeilen ohne feste Kennung am Inhalt erkennen. Mit laufender Referenz auch an Tag und Betrag gegen Dateien abgleichen, wie
 * Zeilen mit fester Kennung, und die Verbindung festhalten (`laufende-referenz.ts`). Ergänzt `plan`.
 */
async function planFallback(
  tx: Tx,
  accountId: string,
  source: { createdAt: Date; cutoverDate: string | null },
  rows: Row[],
  { stableIds, laufend }: Fallback,
  eventOf: (t: ParsedTransaction) => string | undefined,
  taken: Set<string>,
  plan: Plan,
) {
  const bewegung = (row: Row) => laufend?.movements.get(eventOf(row) ?? "");
  const { erkannt, gebunden, gespeichert } = await schonMitDatei(tx, accountId, laufend?.sourceId, rows, bewegung);
  const vergeben = [...stableIds, ...plan.linked.flatMap(({ transactionId }) => transactionId ?? []), ...erkannt.values()];
  const planned = await planFallbackRows(
    tx,
    accountId,
    rows.filter((row) => !erkannt.has(row)),
    vergeben,
    taken,
    gespeichert,
    (row) => bewegung(row) !== undefined,
  );
  const laufende = planned.rows.filter(bewegung);
  const dateien = await otherImports(
    tx,
    accountId,
    laufende.map((row) => row.bookingDate),
    vergeben,
    source.cutoverDate ? source.createdAt : undefined,
    planned.observed.map((row) => row.dedupHash),
  );
  const paare = await mitDateienPaaren(tx, laufende, dateien);
  plan.observedHashes.push(...planned.observed);
  plan.observedIds.push(...erkannt.values());
  for (const row of planned.rows) {
    const movement = bewegung(row);
    const transactionId = paare.get(row);
    if (!movement || !transactionId) {
      plan.insert.push(row);
      continue;
    }
    // Steht noch unter einer laufenden Nummer, die Bank schreibt ihn jetzt anders: Je Umsatz gibt es nur eine Bewegung
    if (gebunden.has(transactionId)) {
      plan.observedIds.push(transactionId);
      continue;
    }
    plan.linked.push({ movement: { ...movement, sourceEventId: dateiKennung(row, transactionId) }, transactionId });
    plan.fileDays.push(`${row.entryReference}: ${mitDateiVerbunden(row.bookingDate)}`);
  }
}

/** Welche Umsätze neu angelegt werden und welche Bewegung zu welchem Umsatz gehört (neu oder per Alias) */
export async function planRows(
  tx: Tx,
  accountId: string,
  source: { createdAt: Date; cutoverDate: string | null; provider: string },
  rows: Row[],
  fresh: Map<string, ImportMovement>,
  eventOf: (t: ParsedTransaction) => string | undefined,
  windowFrom: string | undefined,
  fallback?: Fallback,
) {
  const known = await knownHashes(
    tx,
    accountId,
    rows.map((r) => r.dedupHash),
  );
  const aliases = await aliasCandidates(
    tx,
    accountId,
    source,
    rows.filter((r) => fresh.has(eventOf(r) ?? "")).map((r) => r.dedupHash),
  );
  const abgleichbar = dateiAbgleichbar(source.provider, windowFrom);
  const paypal =
    source.provider === "paypal"
      ? await paypalDateiabgleich(
          tx,
          accountId,
          rows.filter((r) => eventOf(r) === undefined || fresh.has(eventOf(r) ?? "")),
          "abruf",
        )
      : new Map();
  const inFiles = await otherImports(
    tx,
    accountId,
    [...fresh.values()].filter(abgleichbar).map((m) => m.bookingDate),
    [...aliases.values(), ...[...paypal.values()].flat()],
    // Mit Stichtag nur Dateien nach der Bindung; eine Bindung ohne Stichtag (vor 3b) gleicht wie bisher mit allen ab
    source.cutoverDate ? source.createdAt : undefined,
  );
  const plan: Plan = { insert: [], linked: [], fileDays: [], observedHashes: [], observedIds: [] };
  const { insert, linked, fileDays, observedHashes, observedIds } = plan;
  const taken = new Set<string>();
  const fallbackRows: Row[] = [];
  const paypalMatches = new Map<string, string[]>();
  for (const row of rows) {
    const event = eventOf(row);
    if (event !== undefined && fallback?.events.has(event)) {
      if (fallback.accepted.has(event)) fallbackRows.push(row);
      continue;
    }
    if (event === undefined) {
      const originals = paypal.get(row);
      if (originals) {
        const previous = await paypalAbrufBereitsVorhanden(tx, accountId, row);
        if (previous) {
          observedIds.push(previous);
          continue;
        }
        const hash = known.has(row.dedupHash) || taken.has(row.dedupHash) ? await freeHash(tx, accountId, row, taken) : row.dedupHash;
        taken.add(hash);
        insert.push({ ...row, dedupHash: hash });
        paypalMatches.set(hash, originals);
        continue;
      }
      // Sobald auch mehrdeutige Zeilen nach Inhalt abgeglichen werden, müssen beide Wege gemeinsam zählen.
      if (fallback) {
        fallbackRows.push(row);
        continue;
      }
      if (known.has(row.dedupHash)) observedHashes.push(row);
      else if (!taken.has(row.dedupHash)) {
        insert.push(row);
        taken.add(row.dedupHash);
      }
      continue;
    }
    const movement = fresh.get(event);
    // Bekannt, abgelehnt oder schon einmal in dieser Lieferung: kein Umsatz
    if (!movement) continue;
    fresh.delete(event);
    const originals = paypal.get(row);
    const alias = originals ? undefined : aliases.get(row.dedupHash);
    const inFile = `${movement.bookingDate}|${movement.amount}`;
    // An Tag und Betrag schon aus Datei oder FinTS (`dateiAbgleichbar`): mit dieser Zeile verbunden, damit sie verbraucht ist
    const fromFile = !alias && abgleichbar(movement) ? inFiles.get(inFile)?.shift() : undefined;
    if (alias) linked.push({ movement, transactionId: alias });
    else if (fromFile) {
      linked.push({ movement, transactionId: fromFile });
      fileDays.push(`${event}: ${mitDateiVerbunden(movement.bookingDate)}`);
    } else {
      const hash = known.has(row.dedupHash) || taken.has(row.dedupHash) ? await freeHash(tx, accountId, row, taken) : row.dedupHash;
      taken.add(hash);
      insert.push({ ...row, dedupHash: hash });
      linked.push({ movement, hash });
      if (originals) paypalMatches.set(hash, originals);
    }
  }

  if (fallback) await planFallback(tx, accountId, source, fallbackRows, fallback, eventOf, taken, plan);

  return { ...plan, paypalMatches };
}
