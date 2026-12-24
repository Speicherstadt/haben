import { bookingIdOf, type BuchhaltungsbutlerPreview, type DatevBooking, readExportFiles, type ExportPart } from "@haben/import";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { sha256Of } from "../../storage.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { addArchiveFiles, ArchiveError, type ArchiveItem, BB_ORIGINAL_NOTE, datevOverlap, MAX_ARCHIVE_SIZE, prepareArchiveFile } from "./archive-store.ts";
import { datevStackOverlap } from "./datev-abgleich.ts";

/*
 * Originale eines BuchhaltungsButler-Exports ablegen. Was dagegen spricht, steht vor dem ersten Schreiben fest: Abgelegte
 * Dateien lassen sich nicht mehr löschen.
 */

export const MAX_BB_EXPORT_SIZE = 500 * 1024 * 1024;

export interface BbAblage {
  /** Noch nicht archivierte Originale, der Stapel zuletzt */
  neu: ArchiveItem[];
  /** Archivierte Stapel mit genau diesen Buchungen; dann ist der Stapel selbst nicht in `neu` */
  stapelIds: string[];
}

/** Liest, was abzulegen ist; wirft ArchiveError, wenn der Stapel oder ein Beleg dem Archiv widerspricht */
export async function bbAblage(parts: ExportPart[], preview: BuchhaltungsbutlerPreview): Promise<BbAblage> {
  const { datev, datevName } = readExportFiles(parts, undefined, true);
  const jahre = [...new Set(preview.jahre.map((j) => j.year))];
  const beginnMonat = (await loadCompany()).wirtschaftsjahrBeginn;
  const stapel = prepareArchiveFile(
    { bytes: datev, filename: datevName, kind: "datev", year: jahre[0]!, note: BB_ORIGINAL_NOTE, beginnMonat },
    MAX_ARCHIVE_SIZE,
  );
  const stapelIds = await archivierteStapel(stapel);
  await kennungenPruefen(preview);

  const originale = parts
    .map((part) => ({ part, sha256: sha256Of(part.bytes) }))
    // Der Stapel selbst liegt als DATEV-Datei im Archiv
    .filter(({ sha256 }, i, alle) => sha256 !== stapel.sha256 && alle.findIndex((o) => o.sha256 === sha256) === i);
  const f = schema.archiveFiles;
  const vorhanden = new Set(
    (
      await db
        .select({ sha256: f.sha256 })
        .from(f)
        .where(
          inArray(
            f.sha256,
            originale.map((o) => o.sha256),
          ),
        )
    ).map((r) => r.sha256),
  );
  const neu = originale
    .filter((o) => !vorhanden.has(o.sha256))
    .map(({ part }) =>
      prepareArchiveFile({ bytes: part.bytes, filename: part.name, kind: "sonstiges", year: jahre[0]!, jahre, note: BB_ORIGINAL_NOTE }, MAX_BB_EXPORT_SIZE),
    );
  return { neu: stapelIds.length > 0 ? neu : [...neu, stapel], stapelIds };
}

/** Legt die Originale in einer Transaktion ab; liefert die Archivdateien des Buchungsstapels */
export async function bbOriginaleAblegen(actor: string, { neu, stapelIds }: BbAblage): Promise<string[]> {
  const ids = neu.length > 0 ? await addArchiveFiles(actor, neu) : [];
  return stapelIds.length > 0 ? stapelIds : ids.slice(-1);
}

/**
 * Archivierte Stapel, die dieselben Buchungen schon enthalten, auch auf mehrere Dateien verteilt; leer, wenn der Zeitraum
 * frei ist. Jeder neue Export trägt einen neuen Zeitstempel und ist deshalb nicht an der Prüfsumme zu erkennen.
 */
async function archivierteStapel(stapel: ArchiveItem): Promise<string[]> {
  const f = schema.archiveFiles;
  const [dieselbe] = await db.select({ id: f.id }).from(f).where(eq(f.sha256, stapel.sha256));
  if (dieselbe) return [dieselbe.id];
  const { header, dateFrom, dateTo } = stapel.meta!;
  const dateien = await db.select({ id: f.id }).from(f).where(datevStackOverlap(dateFrom, dateTo)).orderBy(asc(f.uploadedAt), asc(f.id));
  if (dateien.length === 0) return [];
  // Zeitraum aus dem Kopf: Eine archivierte Buchung darin, die im neuen Stapel fehlt, ist ein Unterschied
  const von = [header.dateFrom ?? dateFrom, dateFrom].sort()[0]!;
  const bis = [header.dateTo ?? dateTo, dateTo].sort()[1]!;
  const b = schema.datevBookings;
  const ids = dateien.map((d) => d.id);
  const archiviert = await db
    .select({ date: b.date, raw: b.raw })
    .from(b)
    .where(and(inArray(b.fileId, ids), sql`${b.date} between ${von} and ${bis}`));
  if (gleicheBuchungen(archiviert, stapel.bookings)) return ids;
  throw new ArchiveError(
    `${await datevOverlap(db, stapel.filename, dateFrom, dateTo)} Dieser Export enthält andere Buchungen als das Archiv. Exportiere aus BuchhaltungsButler nur den Zeitraum, der noch fehlt.`,
  );
}

type Buchung = Pick<DatevBooking, "date" | "raw">;

function gleicheBuchungen(a: readonly Buchung[], b: readonly Buchung[]): boolean {
  if (a.length !== b.length) return false;
  const [x, y] = [a.map(inhalt).sort(), b.map(inhalt).sort()];
  return x.every((zeile, i) => zeile === y[i]);
}

/** Alle Spalten außer dem Verweis auf den Beleg, der beim Nachreichen dazukommt, und dem Kennzeichen „Festschreibung“ */
const inhalt = ({ date, raw }: Buchung) =>
  JSON.stringify([
    date,
    bookingIdOf(raw),
    ...Object.entries(raw)
      .filter(([titel, wert]) => wert !== "" && titel !== "Beleglink" && titel !== "Festschreibung" && !titel.startsWith("Beleginfo"))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  ]);

/**
 * Ein archivierter Beleg derselben Kennung muss dieselbe Buchung sein, sonst fiele der neue beim Import still weg.
 * Möglich ist das bei abweichendem Wirtschaftsjahr, wenn zwei Exporte im selben Kalenderjahr beginnen. Beginnt dort ein
 * Teilzeitraum erst im folgenden Kalenderjahr, trägt umgekehrt dieselbe Buchung eine andere Kennung und läge doppelt.
 */
async function kennungenPruefen(preview: BuchhaltungsbutlerPreview): Promise<void> {
  const v = schema.lexofficeVouchers;
  const neu = new Map(preview.vouchers.map(({ voucher }) => [voucher.lexofficeId, voucher]));
  const ohneJahr = (id: string) => id.replace(/^booking\/\d{4}\//, "");
  const archiviert = await db
    .select({ id: v.lexofficeId, date: v.date, gross: v.gross })
    .from(v)
    .where(and(eq(v.source, "buchhaltungsbutler"), inArray(sql`regexp_replace(${v.lexofficeId}, '^booking/[0-9]{4}/', '')`, [...neu.keys()].map(ohneJahr))));
  const bekannt = archiviert.filter((alt) => neu.has(alt.id));
  const bekannteIds = new Set(bekannt.map((alt) => alt.id));
  const beleg = (id: string, { date, gross }: { date: string; gross: number }) => `${ohneJahr(id)} ${date} ${gross}`;
  const fehlende = new Set([...neu].filter(([id]) => !bekannteIds.has(id)).map(([id, voucher]) => beleg(id, voucher)));
  const doppelt = archiviert.filter((alt) => !neu.has(alt.id) && fehlende.has(beleg(alt.id, alt)));
  if (doppelt.length > 0)
    throw new ArchiveError(
      `Diese Belege liegen schon mit einem anderen Jahr in der Kennung im Archiv: ${kennungen(doppelt)}. Exportiere ab dem Beginn des Wirtschaftsjahres oder nur den Zeitraum, der noch fehlt.`,
    );
  const andere = bekannt.filter((alt) => alt.date !== neu.get(alt.id)!.date || alt.gross !== neu.get(alt.id)!.gross);
  if (andere.length === 0) return;
  throw new ArchiveError(`Unter diesen Buchungsnummern liegen im Archiv schon Belege mit anderem Datum oder Betrag: ${kennungen(andere)}.`);
}

/** Höchstens fünf Kennungen, der Rest als Anzahl */
function kennungen(belege: readonly { id: string }[]): string {
  const ids = belege.map(({ id }) => id.replace("booking/", ""));
  return `${ids.slice(0, 5).join(", ")}${ids.length > 5 ? ` und ${ids.length - 5} weitere` : ""}`;
}
