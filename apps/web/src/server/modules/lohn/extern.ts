import { externeLohnBuchung, inCents, lohnStornoBuchung, monatsgrenzen, monatsname, type TaxCode } from "@haben/core";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { lockFileUse } from "../../db/file-in-use.ts";
import { MAX_DOCUMENT_SIZE } from "../../grenzen.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { loadFile, sha256Of, sniff, storeFile } from "../../storage.ts";
import { openBooks, post } from "../buchhaltung/index.ts";
import { kleinunternehmerHistory } from "../stammdaten/index.ts";
import { type Employee, LohnError } from "./employees.ts";

/*
 * Extern abgerechneter Lohn (#2159): Rechnet das Lohnbüro, die Kanzlei oder ein anderes Programm einen Monat ab, übernimmt
 * Haben nur die Ergebnisse mit der Abrechnung als Beleg und bucht sie wie eine eigene Abrechnung (externeLohnBuchung in
 * @haben/core), auf den letzten Tag des Monats. Bezahlt wird im Bankabgleich gegen dieselben Verbindlichkeiten. Haben
 * meldet für externe Monate nichts: keine Lohnsteuer-Anmeldung, kein Lohnkonto, keine Bescheinigung.
 *
 * Je Mitarbeiter und Monat gibt es entweder eine Abrechnung von Haben oder externe (Trigger aus 0475). Beide Wege sperren
 * vorher den Mitarbeiter, damit zwei gleichzeitige Anfragen nicht beide durchkommen.
 *
 * Ein Sachbezug für den Dienstwagen ist zugleich ein Umsatz mit Umsatzsteuer (#3052). Er geht wie jede Buchung in die
 * Voranmeldung des Monats; ist sie schon gesendet, zeigt der Abgleich im Journal die Abweichung, und eine berichtigte
 * Anmeldung ist fällig. Abgelehnt wird das nicht: Auch Rechnungen und Gutschriften bucht Haben so, und eine Korrektur
 * alter Monate soll möglich bleiben.
 */

export type ExterneAbrechnung = typeof schema.externalPayslips.$inferSelect;

const cents = (label: string) =>
  inCents(
    z
      .number({ error: `${label} fehlt` })
      .int(`${label} in Cent`)
      .min(0, `${label} darf nicht negativ sein`)
      .max(10_000_000_00),
  );

export const externeAbrechnungSchema = z.object({
  employeeId: z.uuid(),
  monat: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Monat im Format JJJJ-MM"),
  bezug: z.enum(["laufend", "sonstig"]),
  brutto: cents("Brutto"),
  lohnsteuer: cents("Lohnsteuer"),
  soli: cents("Solidaritätszuschlag").default(0),
  kirchensteuer: cents("Kirchensteuer").default(0),
  svArbeitnehmer: cents("Anteil des Beschäftigten").default(0),
  svArbeitgeber: cents("Aufwand des Arbeitgebers").default(0),
  pauschsteuer: cents("Pauschsteuer").default(0),
  sachbezugKfz: cents("Sachbezug Dienstwagen").default(0),
  fahrtkostenzuschuss: cents("Fahrtkostenzuschuss").default(0),
  auszahlung: cents("Auszahlung"),
  notiz: z.string().trim().max(500).default(""),
});

export const externStornoSchema = z.object({ id: z.uuid(), grund: z.string().trim().max(500).default("") });

export interface ExterneDatei {
  bytes: Uint8Array;
  filename: string;
}

/** Dateiname ohne Pfad und Steuerzeichen */
function dateiname(raw: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Steuerzeichen gehören nicht in einen Dateinamen
  const name = (raw.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return name.slice(0, 200) || "Lohnabrechnung";
}

/** PDF oder Bild der Abrechnung, am Inhalt erkannt */
function dateityp(d: ExterneDatei): string {
  if (d.bytes.byteLength === 0) throw new LohnError("Die Datei der Abrechnung ist leer.");
  if (d.bytes.byteLength > MAX_DOCUMENT_SIZE) throw new LohnError("Die Datei der Abrechnung ist größer als 20 MB.");
  const typ = sniff(d.bytes);
  if (!typ || !["pdf", "png", "jpeg"].includes(typ.kind)) throw new LohnError("Als Abrechnung gehen PDF, PNG oder JPEG.");
  return typ.mimeType;
}

const bezugText = (bezug: ExterneAbrechnung["bezug"]) => (bezug === "laufend" ? "" : ", sonstiger Bezug");

/** Nicht stornierte externe Abrechnungen eines Mitarbeiters im Monat */
async function aktiveExterne(q: Db | Tx, employeeId: string, year: number, month: number) {
  const rows = await q
    .select({ x: schema.externalPayslips })
    .from(schema.externalPayslips)
    .leftJoin(schema.externalPayslipCancellations, eq(schema.externalPayslipCancellations.externalPayslipId, schema.externalPayslips.id))
    .where(
      and(
        eq(schema.externalPayslips.employeeId, employeeId),
        eq(schema.externalPayslips.year, year),
        eq(schema.externalPayslips.month, month),
        isNull(schema.externalPayslipCancellations.id),
      ),
    );
  return rows.map((r) => r.x);
}

/** Warum der Monat sich nicht extern buchen lässt; null = geht */
async function monatGesperrt(tx: Tx, e: Employee, year: number, month: number, bezug: ExterneAbrechnung["bezug"]): Promise<string | null> {
  const { erster, letzter } = monatsgrenzen(year, month);
  if (e.eintritt > letzter) return `${e.vorname} ${e.nachname} ist erst ab dem ${e.eintritt.split("-").reverse().join(".")} beschäftigt.`;
  // Ein sonstiger Bezug darf nach dem Austritt kommen, etwa eine Tantieme für das letzte Jahr
  if (bezug === "laufend" && e.austritt && e.austritt < erster) return `${e.vorname} ${e.nachname} ist im Monat nicht mehr beschäftigt.`;
  const [eigene] = await tx
    .select({ id: schema.payslips.id })
    .from(schema.payslips)
    .leftJoin(schema.payslipCancellations, eq(schema.payslipCancellations.payslipId, schema.payslips.id))
    .where(and(eq(schema.payslips.employeeId, e.id), eq(schema.payslips.year, year), eq(schema.payslips.month, month), isNull(schema.payslipCancellations.id)));
  if (eigene) return `Den Monat ${monatsname(year, month)} rechnet Haben selbst ab. Erst die Abrechnung stornieren oder den Entwurf löschen.`;
  if (bezug === "laufend" && (await aktiveExterne(tx, e.id, year, month)).some((x) => x.bezug === "laufend")) {
    return `Der laufende Lohn für ${monatsname(year, month)} ist schon extern gebucht. Eine Korrektur geht über Stornieren.`;
  }
  return null;
}

/** Bucht eine externe Abrechnung mit ihrer Datei; gibt ihre id zurück */
export async function bucheExterneAbrechnung(actor: string, input: z.input<typeof externeAbrechnungSchema>, datei: ExterneDatei): Promise<string> {
  const { employeeId, monat, bezug, notiz, ...betraege } = externeAbrechnungSchema.parse(input);
  const mimeType = dateityp(datei);
  const sha256 = sha256Of(datei.bytes);
  const year = Number(monat.slice(0, 4));
  const month = Number(monat.slice(5));
  return withActor(actor, async (tx) => {
    // Zuerst die Zeile sperren, dann schreiben (wie abrechnen und stornieren in payroll.ts)
    const [e] = await tx.select().from(schema.employees).where(eq(schema.employees.id, employeeId)).for("update");
    if (!e) throw new LohnError("Den Mitarbeiter gibt es nicht.");
    const gesperrt = await monatGesperrt(tx, e, year, month, bezug);
    if (gesperrt) throw new LohnError(gesperrt);
    const books = await openBooks(tx);
    const datum = monatsgrenzen(year, month).letzter;
    // Als Kleinunternehmer ohne Umsatzsteuer auf den Sachbezug (§ 19 Abs. 1 UStG), nach dem Stand am Tag der Buchung
    const kleinunternehmer = betraege.sachbezugKfz > 0 && (await kleinunternehmerHistory(tx))(datum);
    const r = externeLohnBuchung({ art: e.art, ...betraege }, books.kontenrahmen, books.rechtsform, kleinunternehmer);
    if (!r.ok) throw new LohnError(r.meldung);
    // Unter der Sperre auf den Hash ablegen, damit ein gleichzeitiges Löschen derselben Datei sie nicht entfernt
    await lockFileUse(tx, sha256);
    await storeFile(datei.bytes);
    const [row] = await tx
      .insert(schema.externalPayslips)
      .values({
        employeeId,
        year,
        month,
        bezug,
        art: e.art,
        ...betraege,
        sha256,
        filename: dateiname(datei.filename),
        mimeType,
        size: datei.bytes.byteLength,
        notiz,
      })
      .returning({ id: schema.externalPayslips.id });
    await post(tx, books, {
      date: datum,
      description: `Lohn ${monatsname(year, month)}${bezugText(bezug)} · ${e.vorname} ${e.nachname} (extern abgerechnet)`,
      sourceType: "lohn",
      sourceId: row!.id,
      lines: r.lines,
    });
    return row!.id;
  });
}

/** Storniert eine externe Abrechnung mit Gegenbuchung am Tag der Buchung; danach lässt sich der Monat neu buchen */
export async function storniereExterneAbrechnung(actor: string, input: z.input<typeof externStornoSchema>, heute: string): Promise<void> {
  const { id, grund } = externStornoSchema.parse(input);
  await withActor(actor, async (tx) => {
    const [x] = await tx.select().from(schema.externalPayslips).where(eq(schema.externalPayslips.id, id));
    if (!x) throw new LohnError("Die externe Abrechnung gibt es nicht.");
    await tx.select({ id: schema.employees.id }).from(schema.employees).where(eq(schema.employees.id, x.employeeId)).for("update");
    const [schon] = await tx
      .select({ id: schema.externalPayslipCancellations.id })
      .from(schema.externalPayslipCancellations)
      .where(eq(schema.externalPayslipCancellations.externalPayslipId, id));
    if (schon) throw new LohnError("Die externe Abrechnung ist schon storniert.");
    const [entry] = await tx
      .select()
      .from(schema.journalEntries)
      .where(and(eq(schema.journalEntries.sourceType, "lohn"), eq(schema.journalEntries.sourceId, id), isNull(schema.journalEntries.reversesId)));
    if (!entry) throw new LohnError("Zur externen Abrechnung fehlt die Buchung.");
    await tx.insert(schema.externalPayslipCancellations).values({ externalPayslipId: id, date: heute, reason: grund });
    const lines = await tx.select().from(schema.journalLines).where(eq(schema.journalLines.entryId, entry.id));
    await post(tx, await openBooks(tx), {
      date: entry.date,
      description: `Storno vom ${heute.split("-").reverse().join(".")}: ${entry.description}`,
      sourceType: "lohn",
      sourceId: id,
      reversesId: entry.id,
      // Mit Steuerschlüssel und Bemessung, damit der Storno auch die Umsatzsteuer auf einen Sachbezug zurücknimmt (#3052)
      lines: lohnStornoBuchung(
        lines.map((l) => ({ account: l.account, debit: l.debit, credit: l.credit, taxCode: l.taxCode as TaxCode | null, basis: l.basis })),
      ),
    });
  });
}

export type ExterneAbrechnungMitStorno = Omit<ExterneAbrechnung, "sha256"> & {
  storno: { date: string; reason: string } | null;
  /** Ob Haben Umsatzsteuer auf den Sachbezug gebucht hat; als Kleinunternehmer nicht */
  sachbezugMitUmsatzsteuer: boolean;
};

/** Externe Abrechnungen eines Mitarbeiters, neueste zuerst nach Monat, mit Storno */
export async function externeAbrechnungen(employeeId: string, q: Db | Tx = db): Promise<ExterneAbrechnungMitStorno[]> {
  const mitUmsatzsteuer = sql<boolean>`exists (select 1 from ${schema.journalEntries} e join ${schema.journalLines} l on l.entry_id = e.id
    where e.source_type = 'lohn' and e.source_id = ${schema.externalPayslips.id} and e.reverses_id is null and l.tax_code is not null)`;
  const rows = await q
    .select({ x: schema.externalPayslips, storno: schema.externalPayslipCancellations, sachbezugMitUmsatzsteuer: mitUmsatzsteuer })
    .from(schema.externalPayslips)
    .leftJoin(schema.externalPayslipCancellations, eq(schema.externalPayslipCancellations.externalPayslipId, schema.externalPayslips.id))
    .where(eq(schema.externalPayslips.employeeId, employeeId))
    .orderBy(asc(schema.externalPayslips.year), asc(schema.externalPayslips.month), asc(schema.externalPayslips.createdAt));
  return rows
    .map(({ x: { sha256: _, ...x }, storno, sachbezugMitUmsatzsteuer }) => ({
      ...x,
      storno: storno && { date: storno.date, reason: storno.reason },
      sachbezugMitUmsatzsteuer,
    }))
    .reverse();
}

/** Nicht stornierte externe Abrechnungen eines Jahres oder Monats, für Monatsübersicht und Jahresabschluss */
async function aktiveImZeitraum(q: Db | Tx, year: number, month: number | null) {
  return q
    .select({
      id: schema.externalPayslips.id,
      employeeId: schema.externalPayslips.employeeId,
      month: schema.externalPayslips.month,
      bezug: schema.externalPayslips.bezug,
      brutto: schema.externalPayslips.brutto,
      auszahlung: schema.externalPayslips.auszahlung,
    })
    .from(schema.externalPayslips)
    .leftJoin(schema.externalPayslipCancellations, eq(schema.externalPayslipCancellations.externalPayslipId, schema.externalPayslips.id))
    .where(
      and(
        eq(schema.externalPayslips.year, year),
        month === null ? undefined : eq(schema.externalPayslips.month, month),
        isNull(schema.externalPayslipCancellations.id),
      ),
    )
    .orderBy(asc(schema.externalPayslips.month), asc(schema.externalPayslips.createdAt));
}

export const externeImJahr = (year: number, q: Db | Tx = db) => aktiveImZeitraum(q, year, null);
export const externeImMonat = (year: number, month: number, q: Db | Tx = db) => aktiveImZeitraum(q, year, month);

/** Nicht stornierte externe Abrechnungen für die Liquiditätsvorschau, in derselben Form wie die eigenen; ohne Datei */
export function externeFuerVorschau() {
  const x = schema.externalPayslips;
  return db
    .select({
      employeeId: x.employeeId,
      jahr: x.year,
      monat: x.month,
      bezug: x.bezug,
      auszahlung: x.auszahlung,
      lohnsteuer: sql<number>`${x.lohnsteuer} + ${x.soli} + ${x.kirchensteuer}`.mapWith(Number),
      sozialversicherung: sql<number>`${x.svArbeitnehmer} + ${x.svArbeitgeber}`.mapWith(Number),
    })
    .from(x)
    .leftJoin(schema.externalPayslipCancellations, eq(schema.externalPayslipCancellations.externalPayslipId, x.id))
    .where(isNull(schema.externalPayslipCancellations.id));
}

/** Datei einer externen Abrechnung zum Ansehen */
export async function externeAbrechnungDatei(id: string): Promise<{ filename: string; mimeType: string; bytes: Buffer } | null> {
  const [x] = await db.select().from(schema.externalPayslips).where(eq(schema.externalPayslips.id, id));
  if (!x) return null;
  return { filename: x.filename, mimeType: x.mimeType, bytes: await loadFile(x.sha256) };
}
