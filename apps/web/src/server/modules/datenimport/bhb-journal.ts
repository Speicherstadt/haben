import { REVERSE_CHARGE_IN, type ReverseChargeIn } from "@haben/core";
import type { DatevRcBuchung, ExportPart } from "@haben/import";
import { and, eq, TransactionRollbackError } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { reportInternalError, userMessage } from "../../errors.ts";
import { sha256Of } from "../../storage.ts";
import { bbStapel, startBuchhaltungsbutlerImport } from "../archiv/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { bucheDatevPaket, datevPaketPruefen } from "./datev-buchen.ts";
import { datevPaket } from "./datev-paket.ts";
import { stapelZahlen, type StapelZahlen } from "./datev-vorschau.ts";
import { importPayloadHash } from "./external-import.ts";
import { ExternalImportError } from "./external-validation.ts";

/*
 * BuchhaltungsButler-Export archivieren und buchen. Die Vorschau bucht probeweise in einer Transaktion, die sie zurückrollt:
 * Sie sieht jede Sperre und jede Zeile wie der Import. Ihr Prüfwert hält Dateien, Fälle des § 13b und Zahlen fest; beim
 * Import rechnet Haben ihn neu und bucht nur, wenn er noch stimmt.
 */

/** Quellname im Journal, derselbe wie `--quelle` in docs/buchhaltungsbutler.md */
export const BHB_QUELLE = "BuchhaltungsButler";

export type BhbFaelle = Record<string, ReverseChargeIn>;

/** Buchung nach § 13b; `gebucht`: steht schon im Journal, der Fall lässt sich nicht mehr ändern */
export type BhbRcBuchung = DatevRcBuchung & { gebucht: boolean };

export interface BhbJournalVorschau {
  rc: BhbRcBuchung[];
  /** Null, solange der Fall einer Buchung nach § 13b offen ist */
  ergebnis: (StapelZahlen & { neu: number; vorhanden: number; pruefwert: string }) | null;
}

export async function bhbJournalVorschau(actor: string, parts: ExportPart[], faelle: BhbFaelle): Promise<BhbJournalVorschau> {
  const { paket, rc } = await stapelMitFaellen(parts, faelle);
  if (rc.some((b) => !b.fall)) return { rc, ergebnis: null };
  const geprueft = await datevPaketPruefen(paket);
  const gebucht = await probeweise(actor, (tx) => bucheUndRechne(tx, geprueft));
  return { rc, ergebnis: { ...gebucht, pruefwert: pruefwertVon(parts, rc, gebucht) } };
}

/**
 * Archiviert die Belege und bucht den Stapel, in zwei Schritten: Das Archiv legt schon Vorhandenes nicht doppelt an, das
 * Journal bucht alles oder nichts. Scheitert das Buchen, holt ein neuer Lauf nur das Buchen nach.
 */
export async function bhbImportMitJournal(actor: string, parts: ExportPart[], { faelle, pruefwert }: { faelle: BhbFaelle; pruefwert: string }) {
  const { paket, rc } = await stapelMitFaellen(parts, faelle);
  if (rc.some((b) => !b.fall)) throw new ExternalImportError("Bitte zuerst für jede Buchung nach § 13b den Fall wählen.");
  // Andere Dateien oder Fälle als in der Vorschau: auch nichts archivieren
  if (pruefwert.split(":")[0] !== eingabenPruefwert(parts, rc)) throw veraltet();
  const geprueft = await datevPaketPruefen(paket);
  const archiv = await startBuchhaltungsbutlerImport(actor, parts, { ohneBelege: true });
  try {
    const gebucht = await withActor(actor, async (tx) => {
      const ergebnis = await bucheUndRechne(tx, geprueft);
      if (pruefwertVon(parts, rc, ergebnis) !== pruefwert) throw veraltet();
      return ergebnis;
    });
    return { ...archiv, journal: gebucht };
  } catch (error) {
    const grund = userMessage(error) ?? reportInternalError("BuchhaltungsButler: Buchen fehlgeschlagen", error);
    throw new ExternalImportError(
      `Der Export ist archiviert, gebucht ist nichts: ${grund} Behebe den Grund und rechne die Zahlen neu, oder lade denselben Export später noch einmal hoch.`,
      {
        cause: error,
      },
    );
  }
}

const veraltet = () => new ExternalImportError("Dateien, Auswahl oder Bücher haben sich seit der Vorschau geändert. Bitte die Vorschau noch einmal berechnen.");

/** Der Fall einer schon gebuchten Buchung gilt weiter, auch wenn der Vorschlag anders lautet; eine andere Angabe lehnt der Import ab */
async function stapelMitFaellen(parts: ExportPart[], faelle: BhbFaelle) {
  const { kontenrahmen } = await loadCompany();
  const gebucht = await gebuchteFaelle();
  const { paket, rc } = datevPaket(bbStapel(parts), BHB_QUELLE, { buchungen: { ...Object.fromEntries(gebucht), ...faelle } }, kontenrahmen);
  return { paket, rc: rc.map((b) => ({ ...b, gebucht: gebucht.has(b.externalId) })) };
}

async function gebuchteFaelle(): Promise<Map<string, ReverseChargeIn>> {
  const x = schema.externalImports;
  const rows = await db
    .select({ externalId: x.externalId, payload: x.payload })
    .from(x)
    .where(and(eq(x.source, BHB_QUELLE), eq(x.kind, "journal")));
  return new Map(
    rows.flatMap(({ externalId, payload }) => {
      const codes = new Set((payload.lines as { taxCode: string | null }[]).map((z) => z.taxCode));
      const fall = (Object.keys(REVERSE_CHARGE_IN) as ReverseChargeIn[]).find((f) => codes.has(REVERSE_CHARGE_IN[f].code));
      return fall ? [[externalId, fall] as const] : [];
    }),
  );
}

type Geprueft = Awaited<ReturnType<typeof datevPaketPruefen>>;

async function bucheUndRechne(tx: Tx, geprueft: Geprueft) {
  const { created, duplicates } = await bucheDatevPaket(tx, geprueft);
  const buchungen = geprueft.parsed.entries.filter((e) => e.kind === "journal");
  return { neu: created, vorhanden: duplicates, ...(await stapelZahlen(tx, BHB_QUELLE, buchungen)) };
}

const eingabenPruefwert = (parts: ExportPart[], rc: readonly DatevRcBuchung[]) =>
  importPayloadHash([parts.map((p) => sha256Of(p.bytes)), rc.map((b) => [b.externalId, b.fall])]);

const pruefwertVon = (parts: ExportPart[], rc: readonly DatevRcBuchung[], ergebnis: object) => `${eingabenPruefwert(parts, rc)}:${importPayloadHash(ergebnis)}`;

/** Führt `work` aus und rollt alles zurück */
async function probeweise<T>(actor: string, work: (tx: Tx) => Promise<T>): Promise<T> {
  const ergebnis: T[] = [];
  await withActor(actor, async (tx) => {
    ergebnis.push(await work(tx));
    tx.rollback();
  }).catch((error: unknown) => {
    if (!(error instanceof TransactionRollbackError)) throw error;
  });
  return ergebnis[0]!;
}
