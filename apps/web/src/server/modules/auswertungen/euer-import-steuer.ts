import {
  ACCOUNTS,
  euerZuordnung,
  isPrivateAccount,
  isSaldenvortrag,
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
export function jedesSteuerkontoZaehlt(b: Buchung): boolean {
  const saldoAuf = (gehoert: typeof erfolgOderZahlung) => saldo(b.zeilen.filter((z) => gehoert(b.kontenrahmen, z.account)));
  return nurUmgebucht(b) || saldoAuf(istImportGeldkonto) !== 0 || saldoAuf(erfolgOderZahlung) !== 0;
}

interface Vortragssteuer {
  /** Kontenrahmen, Konto und Seite: Rechnung oder Gutschrift */
  konto: string;
  account: string;
  /** Jahr der ersten Zahlung auf den vorgetragenen Posten */
  jahr: number;
  betrag: Cents;
}

const kontoMitSeite = (kr: Kontenrahmen, account: string, betrag: Cents) => `${kr}|${account}|${Math.sign(betrag)}`;

/** Umsatzsteuer der bis zum Jahresende bezahlten vorgetragenen Posten, auf Konten, die nur mit der Zahlung zählen */
async function bezahlteVortragssteuer(q: Db | Tx, year: number): Promise<Vortragssteuer[]> {
  const s = schema.externalImportSettlements;
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const original = alias(schema.externalImports, "original_import");
  const zahlung = alias(schema.externalImports, "zahlung_import");
  const posten = await q
    .select({ id: original.entryId, ersteZahlung: min(e.date) })
    .from(s)
    .innerJoin(original, eq(original.id, s.originalImportId))
    .innerJoin(zahlung, eq(zahlung.id, s.paymentImportId))
    .innerJoin(e, eq(e.id, zahlung.entryId))
    .where(
      and(
        lt(e.date, kalenderjahrZeitraum(year + 1).von),
        inArray(original.entryId, q.select({ id: l.entryId }).from(l).where(sql`${l.account} ~ '^900[0-9]$'`)),
      ),
    )
    .groupBy(original.entryId);
  const jahrVon = new Map(posten.map((p) => [p.id!, kalenderjahr(p.ersteZahlung!)]));
  const result: Vortragssteuer[] = [];
  for (const block of bloecke([...jahrVon.keys()]))
    for (const b of await buchungen(q, inArray(e.id, block))) {
      const kr = b.kontenrahmen;
      const zaehlt = ohneVorgetrageneUst(b);
      for (const z of b.zeilen) {
        const betrag = z.credit - z.debit;
        if (zaehlt.includes(z) || betrag === 0 || mitEuerZeile(kr, z, "sonst") || !mitEuerZeile(kr, z, "importZahlung")) continue;
        result.push({ konto: kontoMitSeite(kr, z.account, betrag), account: z.account, jahr: jahrVon.get(b.id)!, betrag: Math.abs(betrag) });
      }
    }
  return result;
}

/**
 * Steuer aus dem Saldenvortrag, die eine Umbuchung in die EÜR bringt, je Buchung als Gegenzeile zu ihrer Sollseite. Die Zahlung einer
 * Rechnung, die nur als Vortrag im Journal steht, zählt nicht (ohneVorgetrageneUst). Bucht die Kanzlei den Erlös nach und die Steuer auf
 * „Umsatzsteuer 19 %“ um, zählt sie deshalb erst dort, nicht schon mit der Zahlung wie bei jeder anderen Rechnung.
 *
 * Die ältesten Umbuchungen eines Kontos lösen zuerst den Vortrag auf. Es zählt nur, was bis zum Ende ihres Jahres bezahlt ist: So ändert
 * eine spätere Zahlung kein früheres Jahr.
 */
export async function umgebuchteVortragssteuer(q: Db | Tx, year: number): Promise<Map<string, Zeile[]>> {
  const result = new Map<string, Zeile[]>();
  const steuer = await bezahlteVortragssteuer(q, year);
  if (steuer.length === 0) return result;
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const mitKonto = q
    .select({ id: l.entryId })
    .from(l)
    .where(inArray(l.account, [...new Set(steuer.map((s) => s.account))]));
  const verbraucht = new Map<string, Cents>();
  for (const b of await buchungen(q, and(eq(e.sourceType, "import"), lt(e.date, kalenderjahrZeitraum(year + 1).von), inArray(e.id, mitKonto)))) {
    const kr = b.kontenrahmen;
    const gegenVortrag = b.zeilen.some((z) => isSaldenvortrag(z.account));
    if (b.zeilen.some((z) => offenerPosten(kr, z)) || (!gegenVortrag && !nurUmgebucht(b))) continue;
    const zaehlt = ohneVorgetrageneUst(b);
    for (const z of b.zeilen) {
      const konto = kontoMitSeite(kr, z.account, z.debit - z.credit);
      const bisher = verbraucht.get(konto) ?? 0;
      const bezahlt = steuer.filter((s) => s.konto === konto && s.jahr <= kalenderjahr(b.date)).reduce((summe, s) => summe + s.betrag, 0);
      const betrag = Math.min(Math.abs(z.debit - z.credit), bezahlt - bisher);
      if (betrag <= 0) continue;
      verbraucht.set(konto, bisher + betrag);
      // Gegen den Saldenvortrag aufgelöst: Die Zeile zählt schon nicht, der Vortrag ist aber verbraucht
      if (!zaehlt.includes(z)) continue;
      const gegenzeile = { account: z.account, debit: z.credit > z.debit ? betrag : 0, credit: z.debit > z.credit ? betrag : 0, taxCode: z.taxCode };
      result.set(b.id, [...(result.get(b.id) ?? []), gegenzeile]);
    }
  }
  return result;
}
