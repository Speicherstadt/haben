import {
  ACCOUNTS,
  euerZuordnung,
  isPrivateAccount,
  istDatevSteuerkonto,
  istImportGeldkonto,
  kalenderjahr,
  kalenderjahrZeitraum,
  kontoart,
  type Cents,
  type Kontenrahmen,
} from "@haben/core";
import { and, eq, inArray, lt, min, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { bloecke, buchungen, offenerPosten, ohneVorgetrageneUst, type Buchung, type Zeile, zwischenkontoAlsVorsteuer } from "./euer-journal-buchungen.ts";

/*
 * Umsatz- und Vorsteuer in Buchungen eines übernommenen Journals, die kein Geld bewegen. Vereinnahmte Umsatzsteuer zählt mit der Zahlung
 * des Kunden (§ 11 Abs. 1 Satz 1 EStG, Anleitung zur Anlage EÜR 2026, Zeile 17); wann und wohin eine Kanzlei sie umbucht, ändert nichts.
 */

const saldo = (zeilen: readonly Zeile[]): Cents => zeilen.reduce((summe, z) => summe + z.debit - z.credit, 0);

const mitEuerZeile = (kr: Kontenrahmen, z: Zeile, herkunft: "importZahlung" | "sonst") => euerZuordnung(kr, z.account, herkunft, false, z.taxCode) !== null;

/** Ob sich die Steuerkonten mit einer Zeile in der EÜR gegenseitig aufheben, wie bei „nicht fällig“ (1760, 3810) an „Umsatzsteuer 19 %“ (1776, 3806) */
const nurUmgebucht = ({ kontenrahmen: kr, zeilen }: Buchung): boolean =>
  saldo(zwischenkontoAlsVorsteuer(kr, zeilen).filter((z) => istDatevSteuerkonto(kr, z.account) && mitEuerZeile(kr, z, "importZahlung"))) === 0;

/** Erlös, Aufwand oder ein Weg, auf dem Geld fließt: Geldkonto, Geldtransit, Privatkonto */
const erfolgOderZahlung = (kr: Kontenrahmen, account: string): boolean =>
  kontoart(kr, account) !== "bestand" || istImportGeldkonto(kr, account) || account === ACCOUNTS[kr].geldtransit || isPrivateAccount(kr, account);

/**
 * Ob in einer importierten Buchung jedes Steuerkonto zählt: wenn die Steuer zu einer Einnahme oder Ausgabe gehört, auch über Geldtransit
 * oder privat, und wenn sie nur umgebucht wird, denn dann heben sich beide Seiten auf. Sonst wandert sie in der Bilanz weiter, etwa auf
 * „Verbindlichkeiten aus Steuern“ (1736, 3700), ohne dass etwas gezahlt ist; dann zählen nur die Konten, die auch ohne Zahlung zählen.
 */
export const jedesSteuerkontoZaehlt = (b: Buchung): boolean =>
  nurUmgebucht(b) || saldo(b.zeilen.filter((z) => erfolgOderZahlung(b.kontenrahmen, z.account))) !== 0;

interface Vortragssteuer {
  /** Kontenrahmen und Konto */
  konto: string;
  account: string;
  /** Jahr, ab dem eine Umbuchung sie auflösen kann */
  jahr: number;
  /** Im Haben positiv; negativ bei einer Gutschrift und wenn der Vortrag gegen 9000 aufgelöst wird */
  betrag: Cents;
}

/** Jahr der ersten Zahlung bis zum Jahresende je importierter Buchung */
async function jahrDerErstenZahlung(q: Db | Tx, entryIds: string[], year: number): Promise<Map<string, number>> {
  const s = schema.externalImportSettlements;
  const e = schema.journalEntries;
  const original = alias(schema.externalImports, "original_import");
  const zahlung = alias(schema.externalImports, "zahlung_import");
  const result = new Map<string, number>();
  for (const block of bloecke(entryIds))
    for (const r of await q
      .select({ id: original.entryId, datum: min(e.date) })
      .from(s)
      .innerJoin(original, eq(original.id, s.originalImportId))
      .innerJoin(zahlung, eq(zahlung.id, s.paymentImportId))
      .innerJoin(e, eq(e.id, zahlung.entryId))
      .where(and(inArray(original.entryId, block), lt(e.date, kalenderjahrZeitraum(year + 1).von)))
      .groupBy(original.entryId))
      result.set(r.id!, kalenderjahr(r.datum!));
  return result;
}

/**
 * Umsatzsteuer aus Saldenvorträgen auf Konten, die nur mit der Zahlung zählen: zusammen mit der Forderung vorgetragen ab deren erster
 * Zahlung, als Saldo des Kontos allein vorgetragen sofort, denn dann sagt das Journal nicht, zu welcher Rechnung sie gehört.
 */
async function vorgetrageneSteuer(q: Db | Tx, year: number): Promise<Vortragssteuer[]> {
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const mitVortragskonto = q.select({ id: l.entryId }).from(l).where(sql`${l.account} ~ '^900[0-9]$'`);
  const vortraege = await buchungen(q, and(eq(e.sourceType, "import"), lt(e.date, kalenderjahrZeitraum(year + 1).von), inArray(e.id, mitVortragskonto)));
  const mitSteuer = vortraege.flatMap((b) => {
    const kr = b.kontenrahmen;
    const zaehlt = ohneVorgetrageneUst(b);
    const steuer = b.zeilen.filter((z) => !zaehlt.includes(z) && !mitEuerZeile(kr, z, "sonst") && mitEuerZeile(kr, z, "importZahlung"));
    return steuer.length > 0 ? [{ b, steuer, mitPosten: b.zeilen.some((z) => offenerPosten(kr, z)) }] : [];
  });
  const bezahlt = await jahrDerErstenZahlung(
    q,
    mitSteuer.filter((v) => v.mitPosten).map((v) => v.b.id),
    year,
  );
  return mitSteuer.flatMap(({ b, steuer, mitPosten }) => {
    const jahr = mitPosten ? bezahlt.get(b.id) : kalenderjahr(b.date);
    if (jahr === undefined) return [];
    return steuer.map((z) => ({ konto: `${b.kontenrahmen}|${z.account}`, account: z.account, jahr, betrag: z.credit - z.debit }));
  });
}

/**
 * Steuer aus dem Saldenvortrag, die eine Umbuchung in die EÜR bringt, je Buchung als Gegenzeile zu ihrer Sollseite. Die Zahlung einer
 * Rechnung, die nur als Vortrag im Journal steht, zählt nicht (ohneVorgetrageneUst). Bucht die Kanzlei den Erlös nach und die Steuer auf
 * „Umsatzsteuer 19 %“ um, zählt sie deshalb erst dort, nicht schon mit der Zahlung wie bei jeder anderen Rechnung.
 *
 * Die ältesten Umbuchungen eines Kontos lösen zuerst den Vortrag auf, jede nur, was ihr Jahr schon kennt: So ändert eine spätere Zahlung
 * kein früheres Jahr.
 */
export async function umgebuchteVortragssteuer(q: Db | Tx, year: number): Promise<Map<string, Zeile[]>> {
  const result = new Map<string, Zeile[]>();
  const steuer = await vorgetrageneSteuer(q, year);
  if (steuer.length === 0) return result;
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const mitKonto = q
    .select({ id: l.entryId })
    .from(l)
    .where(inArray(l.account, [...new Set(steuer.map((s) => s.account))]));
  const aufgeloest = new Map<string, Cents>();
  for (const b of await buchungen(q, and(eq(e.sourceType, "import"), lt(e.date, kalenderjahrZeitraum(year + 1).von), inArray(e.id, mitKonto)))) {
    // Rechnung oder Vortrag, oder eine Steuer, die in der Bilanz weiterwandert
    if (b.zeilen.some((z) => offenerPosten(b.kontenrahmen, z)) || !nurUmgebucht(b)) continue;
    for (const z of ohneVorgetrageneUst(b)) {
      const konto = `${b.kontenrahmen}|${z.account}`;
      const bisher = aufgeloest.get(konto) ?? 0;
      const vorgetragen = steuer.filter((s) => s.konto === konto && s.jahr <= kalenderjahr(b.date)).reduce((summe, s) => summe + s.betrag, 0);
      // Eine zurückgenommene Umbuchung gibt die Steuer wieder frei
      const stand = Math.max(Math.min(0, vorgetragen, bisher), Math.min(Math.max(0, vorgetragen, bisher), bisher + z.debit - z.credit));
      const betrag = stand - bisher;
      if (betrag === 0) continue;
      aufgeloest.set(konto, stand);
      const gegenzeile = { account: z.account, debit: Math.max(-betrag, 0), credit: Math.max(betrag, 0), taxCode: z.taxCode };
      result.set(b.id, [...(result.get(b.id) ?? []), gegenzeile]);
    }
  }
  return result;
}
