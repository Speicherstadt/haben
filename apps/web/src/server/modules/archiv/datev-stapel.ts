import { datevBuchungAusArchiv, type DatevHeader, type DatevStack } from "@haben/import";
import { and, asc, count, eq, gte, lt, or, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { ledgerRange } from "../buchhaltung/index.ts";

/* Buchungsstapel aus dem Archiv, gelesen aus der Ablage: Bei Accountable steckt die Datei in einer ZIP */

export interface ArchivStapel {
  sha256: string;
  filename: string;
  stack: DatevStack;
}

const f = schema.archiveFiles;
const b = schema.datevBookings;
/** Ein Nebenstapel aus dem sevDesk-Export eines anderen Jahres ist nicht der Stapel dieses Jahres */
const eigenerStapel = and(eq(f.kind, "datev"), sql`not coalesce(${f.meta} ? 'nebenstapelVon', false)`);

/** Zahl der Buchungen je Tag */
export const stapelTage = () => db.select({ date: b.date, n: count() }).from(b).innerJoin(f, eq(f.id, b.fileId)).where(eigenerStapel).groupBy(b.date);

/** Die Buchungen dieser Geschäftsjahre, je Datei ein Stapel; auch die vor einer Gründung, damit keine unbemerkt wegbleibt */
export async function archivStapel(beginnMonat: number, jahre: readonly number[]): Promise<ArchivStapel[]> {
  if (jahre.length === 0) return [];
  const imJahr = jahre.map((jahr) => {
    const { from, to } = ledgerRange({ beginnMonat }, jahr);
    return and(gte(b.date, from), lt(b.date, to));
  });
  const rows = await db
    .select()
    .from(b)
    .innerJoin(f, eq(f.id, b.fileId))
    .where(and(eigenerStapel, or(...imJahr)))
    .orderBy(asc(f.sha256), asc(b.row));
  const stapel = new Map<string, ArchivStapel>();
  for (const { archive_files: datei, datev_bookings } of rows) {
    const { id: _id, fileId: _fileId, ...ablage } = datev_bookings;
    const { sha256, filename, meta } = datei;
    const eintrag = stapel.get(sha256) ?? { sha256, filename, stack: { header: meta!.header as DatevHeader, bookings: [], warnings: [] } };
    eintrag.stack.bookings.push(datevBuchungAusArchiv(ablage));
    stapel.set(sha256, eintrag);
  }
  return [...stapel.values()];
}
