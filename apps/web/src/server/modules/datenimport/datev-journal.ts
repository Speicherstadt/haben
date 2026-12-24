import { REVERSE_CHARGE_IN, type ReverseChargeIn } from "@haben/core";
import type { DatevProblem, DatevRcBuchung } from "@haben/import";
import { and, eq, inArray, TransactionRollbackError } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { bucheDatevPaket, datevPaketPruefen } from "./datev-buchen.ts";
import { zeileName } from "./datev-name.ts";
import { type DatevPakete, datevPakete, type PaketOptionen, type StapelTeil } from "./datev-paket.ts";
import { stapelZahlen, type StapelZahlen } from "./datev-vorschau.ts";
import { importPayloadHash, lockSource } from "./external-import.ts";
import { ExternalImportError } from "./external-validation.ts";

/*
 * DATEV-Stapel ins Journal buchen, gleich aus welcher Quelle (datev-journal-archiv.ts, bhb-journal.ts). Die Vorschau bucht
 * probeweise in einer Transaktion, die sie zurückrollt: Sie sieht jede Sperre und jede Zeile wie das Buchen. Ihr Prüfwert
 * hält Stapel, Fälle des § 13b und Zahlen fest; beim Buchen rechnet Haben ihn neu und bucht nur, wenn er noch stimmt.
 */

/** Fall des § 13b je Kennung einer Buchung */
export const journalFaelleSchema = z.record(z.string().max(200), z.enum(Object.keys(REVERSE_CHARGE_IN) as ReverseChargeIn[]));
export type JournalFaelle = z.output<typeof journalFaelleSchema>;

/** Was gebucht werden soll; `eingaben` bestimmt den Inhalt eindeutig, etwa die Prüfsummen der Dateien */
export interface JournalAuswahl extends Pick<PaketOptionen, "ausArchiv" | "vortragWeglassen" | "vorjahrImArchiv"> {
  teile: StapelTeil[];
  eingaben: readonly unknown[];
  hinweise?: (pakete: DatevPakete) => string[];
}

/** Buchung nach § 13b; `gebucht`: steht schon im Journal, der Fall lässt sich nicht mehr ändern */
export type JournalRcBuchung = DatevRcBuchung & { name: string; gebucht: boolean };

/** Was sich nicht buchen lässt; `name` ist null, wenn es den ganzen Stapel betrifft */
export type JournalProblem = Pick<DatevProblem, "grund" | "abhilfe"> & {
  name: string | null;
  buchung: Omit<NonNullable<DatevProblem["buchung"]>, "externalId" | "zeile"> | null;
};

export interface JournalVorschau {
  rc: JournalRcBuchung[];
  /** Nicht leer: Haben bucht nichts, auch nicht den Rest */
  probleme: JournalProblem[];
  /** Zahl aller Probleme, auch der nicht aufgeführten */
  problemeGesamt: number;
  /** Null, solange der Fall einer Buchung nach § 13b offen ist oder es Probleme gibt */
  ergebnis: (StapelZahlen & { neu: number; vorhanden: number; pruefwert: string }) | null;
}

/** So viele Probleme zeigt die Vorschau */
const HOECHSTENS = 200;

export async function journalVorschau(actor: string, auswahl: JournalAuswahl, faelle: JournalFaelle): Promise<JournalVorschau> {
  const { pakete, rc, probleme, hinweise } = await paketeMitFaellen(auswahl, faelle);
  const liste = { rc, probleme: probleme.slice(0, HOECHSTENS), problemeGesamt: probleme.length };
  if (probleme.length > 0 || rc.some((b) => !b.fall)) return { ...liste, ergebnis: null };
  const geprueft = await pruefen(pakete);
  const gebucht = await probeweise(actor, (tx) => bucheUndRechne(tx, geprueft, hinweise));
  return { ...liste, ergebnis: { ...gebucht, pruefwert: pruefwertVon(auswahl, rc, gebucht) } };
}

/** Prüft vor dem ersten Schreiben und gibt die Funktion zurück, die bucht; dazwischen kann der Aufrufer archivieren */
export async function journalBuchenVorbereiten(auswahl: JournalAuswahl, { faelle, pruefwert }: { faelle: JournalFaelle; pruefwert: string }) {
  const { pakete, rc, probleme, hinweise } = await paketeMitFaellen(auswahl, faelle);
  if (probleme.length > 0)
    throw new ExternalImportError("Der Stapel enthält Buchungen, die Haben nicht übernehmen kann. Bitte die Vorschau noch einmal berechnen.");
  if (rc.some((b) => !b.fall)) throw new ExternalImportError("Bitte zuerst für jede Buchung nach § 13b den Fall wählen.");
  if (pruefwert.split(":")[0] !== eingabenPruefwert(auswahl, rc)) throw veraltet();
  const geprueft = await pruefen(pakete);
  return (actor: string) =>
    withActor(actor, async (tx) => {
      const ergebnis = await bucheUndRechne(tx, geprueft, hinweise);
      if (pruefwertVon(auswahl, rc, ergebnis) !== pruefwert) throw veraltet();
      return ergebnis;
    });
}

const veraltet = () => new ExternalImportError("Dateien, Auswahl oder Bücher haben sich seit der Vorschau geändert. Bitte die Vorschau noch einmal berechnen.");

/** Der Fall einer schon gebuchten Buchung gilt weiter, auch wenn der Vorschlag anders lautet; eine andere Angabe lehnt der Import ab */
async function paketeMitFaellen({ teile, hinweise, ausArchiv, vortragWeglassen, vorjahrImArchiv }: JournalAuswahl, faelle: JournalFaelle) {
  const { kontenrahmen: firma } = await loadCompany();
  const gebucht = await gebuchteFaelle([...new Set(teile.map((t) => t.quelle))]);
  const ergebnis = datevPakete(teile, {
    rc: { buchungen: { ...Object.fromEntries(gebucht), ...faelle } },
    firma,
    ausArchiv,
    vortragWeglassen,
    vorjahrImArchiv,
  });
  const namen = kennungNamen(teile);
  const name = (externalId: string) => namen.get(externalId) ?? externalId;
  return {
    pakete: ergebnis.pakete,
    rc: ergebnis.rc.map((b) => ({ ...b, name: name(b.externalId), gebucht: gebucht.has(b.externalId) })),
    probleme: ergebnis.probleme.map(({ buchung, grund, abhilfe }): JournalProblem => {
      if (!buchung) return { name: null, buchung: null, grund, abhilfe };
      const { externalId, zeile: _zeile, ...rest } = buchung;
      return { name: name(externalId), buchung: rest, grund, abhilfe };
    }),
    hinweise: hinweise?.(ergebnis) ?? [],
  };
}

function kennungNamen(teile: readonly StapelTeil[]): Map<string, string> {
  return new Map(
    teile.flatMap(({ kennungen, archivdatei }) =>
      kennungen && archivdatei ? [...kennungen].map(([b, id]) => [id, zeileName({ datei: archivdatei.datei, zeile: b.row })] as const) : [],
    ),
  );
}

async function gebuchteFaelle(quellen: string[]): Promise<Map<string, ReverseChargeIn>> {
  const x = schema.externalImports;
  const rows = await db
    .select({ externalId: x.externalId, payload: x.payload })
    .from(x)
    .where(and(inArray(x.source, quellen), eq(x.kind, "journal")));
  return new Map(
    rows.flatMap(({ externalId, payload }) => {
      const codes = new Set((payload.lines as { taxCode: string | null }[]).map((z) => z.taxCode));
      const fall = (Object.keys(REVERSE_CHARGE_IN) as ReverseChargeIn[]).find((f) => codes.has(REVERSE_CHARGE_IN[f].code));
      return fall ? [[externalId, fall] as const] : [];
    }),
  );
}

type Geprueft = Awaited<ReturnType<typeof datevPaketPruefen>>;

async function pruefen(pakete: DatevPakete["pakete"]): Promise<Geprueft[]> {
  const mitBuchungen = pakete.filter((p) => p.entries.length > 0);
  if (mitBuchungen.length === 0) throw new ExternalImportError("Die Auswahl enthält keine Buchung, die Haben ins Journal schreibt.");
  return Promise.all(mitBuchungen.map(datevPaketPruefen));
}

async function bucheUndRechne(tx: Tx, geprueft: readonly Geprueft[], hinweise: readonly string[]) {
  // Alle Quellen vor Kasse und Hash-Kette sperren, stets in derselben Reihenfolge: Sonst blockierten sich zwei Läufe gegenseitig
  for (const quelle of geprueft.map((p) => p.parsed.source).sort()) await lockSource(tx, quelle);
  const laeufe: Awaited<ReturnType<typeof bucheDatevPaket>>[] = [];
  for (const paket of geprueft) laeufe.push(await bucheDatevPaket(tx, paket));
  const summe = (feld: "created" | "duplicates") => laeufe.reduce((n, l) => n + l[feld], 0);
  const buchungen = geprueft.flatMap((p) => p.parsed.entries.filter((e) => e.kind === "journal"));
  const zahlen = await stapelZahlen(
    tx,
    geprueft.map((p) => p.parsed.source),
    buchungen,
  );
  return { neu: summe("created"), vorhanden: summe("duplicates"), ...zahlen, hinweise: [...hinweise, ...zahlen.hinweise] };
}

const eingabenPruefwert = ({ eingaben }: JournalAuswahl, rc: readonly DatevRcBuchung[]) => importPayloadHash([eingaben, rc.map((b) => [b.externalId, b.fall])]);

const pruefwertVon = (auswahl: JournalAuswahl, rc: readonly DatevRcBuchung[], ergebnis: object) =>
  `${eingabenPruefwert(auswahl, rc)}:${importPayloadHash(ergebnis)}`;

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
