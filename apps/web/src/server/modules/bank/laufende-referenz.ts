import { type ImportMovement, knownMovement, LAUFENDE_REFERENZ, type ParsedTransaction, transactionHash } from "@haben/import";
import { and, eq, inArray, ne, or, type SQL, sql } from "drizzle-orm";
import { inBloecken } from "../../db/in-bloecken.ts";
import { schema, type Tx } from "../../db/index.ts";
import { sha256Of } from "../../storage.ts";

/*
 * Bankreferenz aus Tag und laufender Nummer (`LAUFENDE_REFERENZ`, #4402): Sie hält keinen Umsatz fest, weil die Nummer beim
 * nächsten Abruf einem anderen gehören kann. Was ein Abruf mit einem Dateiumsatz verbunden hat, steht deshalb unter einer
 * Kennung aus dem Inhalt in `import_movements`; sonst nähme die nächste Zahlung über denselben Betrag den Dateiumsatz.
 */

type Row = ParsedTransaction & { dedupHash: string };

/** Angenommene Bewegungen mit laufender Nummer, je Prüfkennung ihrer Zeile */
export type Laufend = { sourceId: string; movements: ReadonlyMap<string, ImportMovement> };

/** Beginn der Kennung einer Bewegung, die Haben am Inhalt mit einem Dateiumsatz verbunden hat */
export const MIT_DATEI = "~datei:";

const nameVon = (name: string) => name.toLowerCase().replace(/\s+/g, " ").trim();
/** Tag, Betrag, Gegen-IBAN und Verwendungszweck wie im Dubletten-Hash; der Name steht dahinter, weil Banken ihn ändern */
const inhalt = (row: Row) => `${MIT_DATEI}${transactionHash(row, 0)}:`;
const inhaltUndName = (row: Row) => `${inhalt(row)}${sha256Of(Buffer.from(nameVon(row.counterpartyName)))}:`;

/** Bewegung von Enable Banking unter einer laufenden Nummer; `import_movements` muss in der Abfrage stehen */
export function unterLaufenderNummer(): SQL {
  const m = schema.importMovements;
  return sql`(${m.sourceEventId} ~ ${LAUFENDE_REFERENZ.source} and exists (
    select 1 from import_sources quelle where quelle.id = ${m.sourceId} and quelle.provider = 'enablebanking'))`;
}

export function gruppiert<T>(liste: Iterable<T>, schluessel: (eintrag: T) => string | undefined): Map<string, T[]> {
  const gruppen = new Map<string, T[]>();
  for (const eintrag of liste) {
    const key = schluessel(eintrag);
    if (key === undefined) continue;
    const gruppe = gruppen.get(key);
    if (gruppe) gruppe.push(eintrag);
    else gruppen.set(key, [eintrag]);
  }
  return gruppen;
}

/** Zeile und Eintrag gehören zusammen, wenn ihre Schlüssel gleich sind; ohne Schlüssel passt nichts */
type Regel<R, E> = [zeile: (row: R) => string | undefined, eintrag: (eintrag: E) => string | undefined];

/** Ordnet zu, was zusammengehört: erst alle Zeilen nach der ersten Regel, dann die übrigen nach der nächsten; jeder Eintrag einmal */
function zuordnen<R, E>(rows: readonly R[], eintraege: readonly E[], regeln: Regel<R, E>[]): Map<R, E> {
  const frei = new Set(eintraege);
  const paare = new Map<R, E>();
  for (const [zeile, eintrag] of regeln) {
    if (frei.size === 0) break;
    const schlangen = gruppiert(frei, eintrag);
    for (const row of rows) {
      if (paare.has(row)) continue;
      const passend = schlangen.get(zeile(row) ?? "")?.shift();
      if (passend === undefined) continue;
      frei.delete(passend);
      paare.set(row, passend);
    }
  }
  return paare;
}

/** Dateiumsätze, die ein früherer Abruf dieser Quelle am Inhalt oder noch unter einer laufenden Nummer verbunden hat */
async function verbundeneDateien(tx: Tx, sourceId: string | undefined, days: string[]) {
  if (!sourceId || days.length === 0) return [];
  const m = schema.importMovements;
  return tx
    .select({ event: m.sourceEventId, details: m.details, day: m.bookingDate, amount: m.amount, transactionId: m.transactionId })
    .from(m)
    .innerJoin(schema.bankTransactions, eq(schema.bankTransactions.id, m.transactionId))
    .innerJoin(schema.bankImports, eq(schema.bankImports.id, schema.bankTransactions.importId))
    .where(
      and(
        eq(m.sourceId, sourceId),
        inArray(m.bookingDate, days),
        ne(schema.bankImports.format, "enablebanking"),
        or(sql`starts_with(${m.sourceEventId}, ${MIT_DATEI})`, sql`${m.sourceEventId} ~ ${LAUFENDE_REFERENZ.source}`),
      ),
    )
    .orderBy(m.createdAt, m.id);
}

type Verbunden = Awaited<ReturnType<typeof verbundeneDateien>>[number];

/** Darüber (Zeilen mal alte Verbindungen an einem Tag über einen Betrag) kostete der Vergleich je Abruf mehrere Sekunden */
const HOECHSTENS_VERGLEICHE = 100_000;

/**
 * Verbindungen aus der Zeit vor `MIT_DATEI` am Prüfwert der Lieferung: Er enthält die damalige Nummer, stimmt also, wenn man sie
 * in die heutige Zeile einsetzt und die Bank sonst nichts geändert hat.
 */
function amPruefwert(rows: readonly Row[], verbunden: readonly Verbunden[], bewegung: (row: Row) => ImportMovement | undefined): Map<Row, Verbunden> {
  const key = ({ day, amount }: Verbunden) => `${day}|${amount}`;
  const alte = gruppiert(verbunden, (eintrag) => (eintrag.event.startsWith(MIT_DATEI) ? undefined : key(eintrag)));
  const paare = new Map<Row, Verbunden>();
  for (const [tagUndBetrag, gruppe] of gruppiert(rows, (row) => `${row.bookingDate}|${row.amount}`)) {
    const frei = new Set(alte.get(tagUndBetrag));
    if (gruppe.length * frei.size > HOECHSTENS_VERGLEICHE) continue;
    for (const row of gruppe) {
      const movement = bewegung(row)!;
      const passt = [...frei].find(({ event, details }) => {
        const damals = { ...movement, sourceEventId: event, references: { ...movement.references, providerReference: event } };
        return knownMovement(damals).details === details;
      });
      if (!passt) continue;
      frei.delete(passt);
      paare.set(row, passt);
    }
  }
  return paare;
}

/** Dubletten-Hashes der gespeicherten Umsätze je Inhalt; die Vorkommen können Lücken haben, wo ein Dateiumsatz verbunden ist */
async function gespeicherteVorkommen(tx: Tx, accountId: string, days: string[]): Promise<Map<string, string[]>> {
  if (days.length === 0) return new Map();
  const t = schema.bankTransactions;
  const umsaetze = await tx
    .select({
      hash: t.dedupHash,
      bookingDate: t.bookingDate,
      amount: t.amount,
      counterpartyIban: t.counterpartyIban,
      purpose: t.purpose,
    })
    .from(t)
    .where(and(eq(t.bankAccountId, accountId), inArray(t.bookingDate, days)));
  const jeInhalt = gruppiert(umsaetze, (umsatz) => transactionHash({ ...umsatz, counterpartyIban: umsatz.counterpartyIban ?? undefined }, 0));
  return new Map([...jeInhalt].map(([key, gruppe]) => [key, gruppe.map(({ hash }) => hash)]));
}

/**
 * Zeilen, die ein früherer Abruf schon mit einem Dateiumsatz verbunden hat, mit diesem Umsatz (`erkannt`). `gebunden` sind alle
 * verbundenen Dateiumsätze, `gespeichert` die Vorkommen je Inhalt an den Tagen der Zeilen.
 */
export async function schonMitDatei(
  tx: Tx,
  accountId: string,
  sourceId: string | undefined,
  alle: readonly Row[],
  bewegung: (row: Row) => ImportMovement | undefined,
) {
  const rows = alle.filter(bewegung);
  const days = [...new Set(rows.map((row) => row.bookingDate))];
  const verbunden = await verbundeneDateien(tx, sourceId, days);
  const frueher = amPruefwert(rows, verbunden, bewegung);
  const bis = (event: string, teile: number) => `${event.split(":").slice(0, teile).join(":")}:`;
  const amInhalt = zuordnen(
    rows.filter((row) => !frueher.has(row)),
    verbunden.filter(({ event }) => event.startsWith(MIT_DATEI)),
    [
      [inhaltUndName, ({ event }) => bis(event, 3)],
      [inhalt, ({ event }) => bis(event, 2)],
    ],
  );
  return {
    erkannt: new Map([...frueher, ...amInhalt].map(([row, { transactionId }]) => [row, transactionId])),
    gebunden: new Set(verbunden.map(({ transactionId }) => transactionId)),
    gespeichert: await gespeicherteVorkommen(tx, accountId, days),
  };
}

/** Kennung einer neuen Verbindung; mit dem Umsatz am Ende bleibt sie auch bei gleichen Zahlungen am selben Tag eindeutig */
export const dateiKennung = (row: Row, transactionId: string) => `${inhaltUndName(row)}${transactionId}`;

const ibanVon = (iban: string | null | undefined) => iban?.replace(/\s+/g, "").toUpperCase() || undefined;

/**
 * Welche Zeile welchen Dateiumsatz gleichen Tags und Betrags bekommt (`dateien` aus `otherImports`): zuerst nach Gegen-IBAN, dann
 * nach Name, sonst der Reihe nach, aber nie gegen eine andere IBAN. Stimmt auch der Verwendungszweck, ist die Zeile schon am Inhalt
 * erkannt. Die Verbindung bleibt gespeichert, eine falsche ließe also dauerhaft eine Zahlung fehlen.
 */
export async function mitDateienPaaren(tx: Tx, rows: readonly Row[], dateien: ReadonlyMap<string, string[]>): Promise<Map<Row, string>> {
  const t = schema.bankTransactions;
  const gegenseiten = await inBloecken([...dateien.values()].flat(), (block) =>
    tx.select({ id: t.id, name: t.counterpartyName, iban: t.counterpartyIban }).from(t).where(inArray(t.id, block)),
  );
  const jeId = new Map(gegenseiten.map((umsatz) => [umsatz.id, umsatz]));
  const paare = new Map<Row, string>();
  for (const [key, gruppe] of gruppiert(rows, (row) => `${row.bookingDate}|${row.amount}`)) {
    const umsaetze = (dateien.get(key) ?? []).map((id) => jeId.get(id)!);
    const gefunden = zuordnen(gruppe, umsaetze, [
      [(row) => ibanVon(row.counterpartyIban), ({ iban }) => ibanVon(iban)],
      [(row) => nameVon(row.counterpartyName) || undefined, ({ name, iban }) => (ibanVon(iban) ? undefined : nameVon(name) || undefined)],
      [(row) => (ibanVon(row.counterpartyIban) ? undefined : nameVon(row.counterpartyName) || undefined), ({ name }) => nameVon(name) || undefined],
      // Der Reihe nach nur, wenn sich die IBANs nicht widersprechen: Eine fehlende Zahlung fällt nicht auf, eine doppelte schon
      [() => "alle", ({ iban }) => (ibanVon(iban) ? undefined : "alle")],
      [(row) => (ibanVon(row.counterpartyIban) ? undefined : "alle"), () => "alle"],
    ]);
    for (const [row, { id }] of gefunden) paare.set(row, id);
  }
  return paare;
}

/**
 * Verteilt die Vorkommen eines Inhalts (Dubletten-Hashes) auf seine Zeilen: zuerst gespeicherte Umsätze mit demselben Namen der
 * Gegenseite, dann die übrigen gespeicherten, dann neue. Der Name entscheidet also nur, wer welchen Umsatz trifft.
 */
export function vorkommenVerteilen(rows: readonly Row[], hashes: readonly string[], namen: ReadonlyMap<string, string>): Map<Row, string> {
  const gespeichert = (hash: string) => (namen.has(hash) ? "gespeichert" : undefined);
  return zuordnen(rows, hashes, [
    [(row) => `Name ${nameVon(row.counterpartyName)}`, (hash) => (namen.has(hash) ? `Name ${nameVon(namen.get(hash)!)}` : undefined)],
    [() => "gespeichert", gespeichert],
    [() => "alle", () => "alle"],
  ]);
}
