import { mitDateienPaaren } from "@haben/core";
import { type ImportMovement, type ParsedTransaction, transactionHash } from "@haben/import";
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { inBloecken } from "../../db/in-bloecken.ts";
import { schema, type Tx } from "../../db/index.ts";
import { otherImports } from "./andere-importe.ts";
import { dateiKennung, gruppiert, type Laufend, schonMitDatei, type Vorkommen, vorkommenVerteilen } from "./laufende-referenz.ts";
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
  gespeichert: Vorkommen,
  mitNummer: (row: Row) => boolean,
  dateiHashes: ReadonlySet<string>,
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
    const vorhanden = (gespeichert.get(inhalt) ?? []).map((u) => u.hash).filter((hash) => !taken.has(hash));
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
  const verteilt = new Map(gruppen.flatMap(({ gruppe, hashes }) => [...vorkommenVerteilen(ohneNummerZuerst(gruppe), hashes, known, dateiHashes, mitNummer)]));
  const candidates = rows.map((row) => ({ ...row, dedupHash: verteilt.get(row)! }));
  return { rows: candidates.filter((row) => !known.has(row.dedupHash)), observed: candidates.filter((row) => known.has(row.dedupHash)) };
}

/**
 * Welche Umsätze eines Abrufs über Tag und Betrag mit Dateiumsätzen abgeglichen werden: bei Bankabrufen auch Tage im Fenster
 * (#2413), bei Zahlungsdienstleistern nur Tage davor; ihre Dubletten klärt der Nutzer als Verdachtspaar.
 */
function dateiAbgleichbar(
  provider: string,
  windowFrom: string | undefined,
  rows: Row[],
  fresh: ReadonlyMap<string, ImportMovement>,
  eventOf: (t: ParsedTransaction) => string | undefined,
  aliases: ReadonlyMap<string, string>,
) {
  const bankAbruf = provider === "enablebanking" || provider === "vivid";
  return rows.filter((row) => {
    const event = eventOf(row);
    if (event === undefined || aliases.has(row.dedupHash)) return false;
    const movement = fresh.get(event);
    return movement && (bankAbruf || (windowFrom !== undefined && movement.bookingDate < windowFrom));
  });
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

/** Bereits verbundene Zahlungen dürfen einer neuen Zahlung die Dateizeile nicht wegnehmen. */
async function laufendeVorbereiten(
  tx: Tx,
  accountId: string,
  rows: Row[],
  eventOf: (t: ParsedTransaction) => string | undefined,
  { laufend, stableIds }: Fallback,
  aliases: ReadonlyMap<string, string>,
) {
  const bewegung = (row: Row) => laufend?.movements.get(eventOf(row) ?? "");
  const bekannt = await schonMitDatei(tx, accountId, laufend?.sourceId, rows, bewegung);
  const offen = rows.filter((row) => bewegung(row) && !bekannt.erkannt.has(row));
  const belegt = new Set([...stableIds, ...aliases.values(), ...bekannt.erkannt.values()]);
  return { ...bekannt, bewegung, offen, belegt };
}

/**
 * Nur noch nicht erkannte laufende Zahlungen konkurrieren mit festen Referenzen um eine Dateizeile. Die
 * Vorkommen je Inhalt zählen, weil sich beim Folgeabruf auch ihre Nummer und damit ihr Hash verschieben kann.
 * Ein Treffer in der gerade zu vergleichenden Datei bleibt dabei ein Kandidat für die gemeinsame Zuordnung.
 */
function konkurrierendeZeilen(feste: Row[], dateien: Awaited<ReturnType<typeof otherImports>>, laufende?: Awaited<ReturnType<typeof laufendeVorbereiten>>) {
  if (!laufende?.offen.length || !dateien.length) return feste;
  const frei = new Set(dateien.map((d) => d.hash));
  const nachInhalt = gruppiert(laufende.offen, (row) => transactionHash(row, 0));
  const neu = [...nachInhalt].flatMap(([inhalt, gruppe]) => {
    const verfuegbar = (laufende.gespeichert.get(inhalt) ?? []).filter((u) => !laufende.belegt.has(u.id) && !frei.has(u.hash));
    const namen = new Map(verfuegbar.map((u) => [u.hash, u.name]));
    const bekannt = vorkommenVerteilen(gruppe, [...namen.keys()], namen, frei, () => true);
    return gruppe.filter((row) => !bekannt.has(row));
  });
  return [...feste, ...neu];
}

/**
 * Zeilen ohne feste Kennung am Inhalt erkennen. Mit laufender Referenz auch an Tag und Betrag gegen Dateien abgleichen, wie
 * Zeilen mit fester Kennung, und die Verbindung festhalten (`laufende-referenz.ts`). Ergänzt `plan`.
 */
async function planFallback(
  tx: Tx,
  accountId: string,
  source: { createdAt: Date; cutoverDate: string | null },
  rows: Row[],
  { stableIds }: Fallback,
  { bewegung, erkannt, gebunden, gespeichert, offen }: Awaited<ReturnType<typeof laufendeVorbereiten>>,
  taken: Set<string>,
  plan: Plan,
) {
  const vergeben = [...stableIds, ...plan.linked.flatMap(({ transactionId }) => transactionId ?? []), ...erkannt.values()];
  const rest = rows.filter((row) => !erkannt.has(row));
  const dateien = await otherImports(
    tx,
    accountId,
    offen.map((row) => row.bookingDate),
    vergeben,
    source.cutoverDate ? source.createdAt : undefined,
    true,
  );
  const planned = await planFallbackRows(
    tx,
    accountId,
    rest,
    vergeben,
    taken,
    gespeichert,
    (row) => bewegung(row) !== undefined,
    new Set(dateien.map((d) => d.hash)),
  );
  const belegt = new Set(planned.observed.map((row) => row.dedupHash));
  const paare = mitDateienPaaren(
    planned.rows.filter(bewegung),
    dateien.filter((d) => !belegt.has(d.hash)),
  );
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
  const paypal =
    source.provider === "paypal"
      ? await paypalDateiabgleich(
          tx,
          accountId,
          rows.filter((r) => eventOf(r) === undefined || fresh.has(eventOf(r) ?? "")),
          "abruf",
        )
      : new Map();
  const abzugleichen = dateiAbgleichbar(source.provider, windowFrom, rows, fresh, eventOf, aliases);
  const dateien = await otherImports(
    tx,
    accountId,
    abzugleichen.map((row) => row.bookingDate),
    [...aliases.values(), ...[...paypal.values()].flat()],
    // Mit Stichtag nur Dateien nach der Bindung; ohne Stichtag (vor 3b) alle.
    source.cutoverDate ? source.createdAt : undefined,
  );
  // Auch laufende Referenzen können besser passen. Ihre Treffer bleiben für planFallback frei.
  const laufende = fallback && (await laufendeVorbereiten(tx, accountId, rows, eventOf, fallback, aliases));
  const paare = mitDateienPaaren(konkurrierendeZeilen(abzugleichen, dateien, laufende), dateien);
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
    const fromFile = paare.get(row);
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

  if (fallback && laufende) await planFallback(tx, accountId, source, fallbackRows, fallback, laufende, taken, plan);

  return { ...plan, paypalMatches };
}
