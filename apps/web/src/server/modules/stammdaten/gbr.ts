import { privatSeite, type Kontenrahmen, type Rechtsform } from "@haben/core";
import { and, eq, notInArray, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { loadCompany } from "./company.ts";

export const gbrPartnerNumberSchema = z
  .number("Beteiligtennummer fehlt.")
  .int("Beteiligtennummer muss zwischen 1 und 9999 liegen.")
  .min(1, "Beteiligtennummer muss zwischen 1 und 9999 liegen.")
  .max(9999, "Beteiligtennummer muss zwischen 1 und 9999 liegen.");
export const gbrPartnerSchema = z.object({
  number: gbrPartnerNumberSchema,
  name: z.string().trim().min(1, "Name fehlt.").max(200),
  /** Bestätigt, dass ein anderer Name unter einer vergebenen Nummer den bisherigen ersetzt (#639) */
  umbenennen: z.boolean().optional(),
});
export const gbrSharesSchema = z
  .array(z.object({ partnerNumber: gbrPartnerNumberSchema, weight: z.number().int().min(0).max(1_000_000) }))
  .min(2, "Mindestens zwei Gesellschafter müssen für das Jahr eingetragen sein.")
  .max(9999)
  .refine((rows) => new Set(rows.map((row) => row.partnerNumber)).size === rows.length, "Jeder Gesellschafter darf nur einmal vorkommen.")
  .refine((rows) => rows.some((row) => row.weight > 0), "Mindestens ein Anteil muss größer als null sein.");

export function listGbrPartners(q: Db | Tx = db) {
  const p = schema.gbrPartners;
  return q.select({ number: p.id, name: p.name }).from(p).orderBy(p.id);
}

async function assertGbr(tx: Tx): Promise<void> {
  if ((await loadCompany(tx)).rechtsform !== "gbr") throw new UserError("Gesellschafter für die Feststellung gibt es nur in der GbR.");
}

/**
 * Legt einen Gesellschafter an. Unter einer vergebenen Nummer ersetzt ein anderer Name den bisherigen nur mit `umbenennen`,
 * damit Speichern (auch mit Enter) nicht still einen vorhandenen Gesellschafter statt eines neuen überschreibt (#639).
 */
export async function saveGbrPartner(actor: string, input: z.input<typeof gbrPartnerSchema>): Promise<void> {
  const { number, name, umbenennen } = gbrPartnerSchema.parse(input);
  const p = schema.gbrPartners;
  await withActor(actor, async (tx) => {
    await assertGbr(tx);
    const neu = tx.insert(p).values({ id: number, name });
    if (umbenennen) {
      await neu.onConflictDoUpdate({ target: p.id, set: { name } });
      return;
    }
    if ((await neu.onConflictDoNothing().returning({ id: p.id })).length > 0) return;
    const [bisher] = await tx.select({ name: p.name }).from(p).where(eq(p.id, number));
    if (bisher && bisher.name !== name)
      throw new UserError(`Die Nummer ${number} gehört schon ${bisher.name}. Für einen neuen Gesellschafter nimm eine freie Nummer.`);
  });
}

export async function saveGbrShares(actor: string, year: number, input: z.input<typeof gbrSharesSchema>): Promise<void> {
  const parsed = gbrSharesSchema.safeParse(input);
  if (!parsed.success) throw new UserError(parsed.error.issues[0]?.message ?? "Verteilungsschlüssel ungültig.");
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new UserError("Jahr ungültig.");
  const s = schema.gbrShares;
  await withActor(actor, async (tx) => {
    await assertGbr(tx);
    // Auch zwei erste Speicherungen desselben Jahres dürfen ihre Gesellschafter nicht mischen.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('haben.gbr_shares'), ${year})`);
    const known = new Set((await listGbrPartners(tx)).map((p) => p.number));
    if (parsed.data.some((row) => !known.has(row.partnerNumber))) throw new UserError("Gesellschafter nicht gefunden.");
    await tx.delete(s).where(
      and(
        eq(s.year, year),
        notInArray(
          s.partnerNumber,
          parsed.data.map((row) => row.partnerNumber),
        ),
      ),
    );
    await tx
      .insert(s)
      .values(parsed.data.map((row) => ({ ...row, year })))
      .onConflictDoUpdate({
        target: [s.year, s.partnerNumber],
        set: { weight: sql`excluded.weight` },
        setWhere: sql`${s.weight} is distinct from excluded.weight`,
      });
  });
}

/**
 * Mit dem Vermerk der Anlage EÜR (#639): Ist für das Jahr kein Schlüssel gespeichert, gelten gleiche Teile
 * (§ 709 Abs. 3 Satz 3 BGB) für alle erfassten Gesellschafter, und so wird er gespeichert. Ein später erfasster
 * Gesellschafter ändert die Feststellung des Jahres dann nicht mehr. Unter derselben Sperre wie saveGbrShares.
 */
export async function gleicheTeileFestschreiben(tx: Tx, year: number): Promise<void> {
  const s = schema.gbrShares;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('haben.gbr_shares'), ${year})`);
  if ((await tx.select({ n: s.partnerNumber }).from(s).where(eq(s.year, year)).limit(1)).length > 0) return;
  const partner = await listGbrPartners(tx);
  if (partner.length < 2) return;
  await tx.insert(s).values(partner.map((p) => ({ year, partnerNumber: p.number, weight: 1 })));
}

/**
 * Gesellschafter einer Buchung (#2540): der an der Buchung, sonst die jüngste nachträgliche Zuordnung (gbr_assignments).
 * Ein Storno folgt der Zuordnung der aufgehobenen Buchung (reverses_id). `buchung` ist die Tabelle oder ihr Alias im Aufrufer.
 */
export function gbrPartnerDerBuchung(buchung: SQL = sql`${schema.journalEntries}`): SQL<number | null> {
  return sql<number | null>`coalesce(${buchung}.gbr_partner_number, (select z.partner_number from gbr_assignments z
    where z.journal_entry_id = coalesce(${buchung}.reverses_id, ${buchung}.id) order by z.version desc limit 1))`;
}

/** Geldbewegungen in der GbR benötigen eine explizite Person, bei anderen Rechtsformen ist das Feld unzulässig. */
export async function gbrPartnerForPosting(tx: Tx, isGbrMovement: boolean, number: number | undefined): Promise<number | null> {
  if (!isGbrMovement) {
    if (number !== undefined) throw new UserError("Die Gesellschafterauswahl gilt für Einlagen und Entnahmen einer GbR.");
    return null;
  }
  if (!gbrPartnerNumberSchema.safeParse(number).success) throw new UserError("Wähle einen Gesellschafter für die Einlage oder Entnahme.");
  const [partner] = await tx.select({ number: schema.gbrPartners.id }).from(schema.gbrPartners).where(eq(schema.gbrPartners.id, number!));
  if (!partner) throw new UserError("Gesellschafter nicht gefunden.");
  return partner.number;
}

/** Ob eine Buchung der GbR ein Privatkonto berührt (privatSeite): Dann gehört sie zu Einlagen oder Entnahmen eines Gesellschafters */
export function gbrPrivatZeilen(books: { rechtsform: Rechtsform; kontenrahmen: Kontenrahmen }, lines: readonly { account: string }[]): boolean {
  return books.rechtsform === "gbr" && lines.some((line) => privatSeite(books.kontenrahmen, line.account) !== null);
}

/**
 * Gesellschafter für einen privat bezahlten Beleg, einen Privatanteil oder eine manuelle Buchung (#2540). Anders als Bank
 * und Kasse ist er auf dem Server freiwillig, weil der Lauf der Dauerbelege ohne bucht (dauerbelege-lauf.ts); die Buchung
 * steht dann in der Feststellung unter „ohne Zuordnung“. Die Oberfläche verlangt ihn. Gewählt nur bei einer Buchung auf ein Privatkonto der GbR (gbrPrivatZeilen).
 */
export async function gbrPartnerWahl(tx: Tx, privat: boolean, number: number | undefined): Promise<number | null> {
  return number === undefined ? null : gbrPartnerForPosting(tx, privat, number);
}
