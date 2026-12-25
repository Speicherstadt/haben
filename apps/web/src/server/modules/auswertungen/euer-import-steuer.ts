import {
  ACCOUNTS,
  euerZuordnung,
  isExternalSettlementPayment,
  isPrivateAccount,
  istDatevSteuerkonto,
  istForderungskonto,
  istImportGeldkonto,
  kalenderjahr,
  kalenderjahrZeitraum,
  kontoart,
  type Cents,
  type Kontenrahmen,
} from "@haben/core";
import { and, eq, inArray, isNotNull, lt, min, notInArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { bloecke, buchungen, offenerPosten, ohneVorgetrageneUst, type Buchung, type Zeile, zwischenkontoAlsVorsteuer } from "./euer-journal-buchungen.ts";

/*
 * Umsatz- und Vorsteuer in den Buchungen eines übernommenen Journals. Vereinnahmte Umsatzsteuer zählt mit der Zahlung des Kunden (§ 11
 * Abs. 1 Satz 1 EStG, Anleitung zur Anlage EÜR 2026, Zeile 17); wann und wohin eine Kanzlei sie umbucht, ändert nichts.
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
 * Ob in einer importierten Buchung jedes Steuerkonto zählt: wenn auf den Geldkonten etwas ein- oder ausgeht, wenn Erlös, Aufwand und
 * Zahlung sich nicht ausgleichen, die Steuer also zu ihnen gehört (etwa beim Verkauf über Geldtransit), und wenn sie nur umgebucht wird,
 * denn dann heben sich beide Seiten auf. Sonst wandert sie in der Bilanz weiter, etwa auf „Verbindlichkeiten aus Steuern“ (1736, 3700),
 * ohne dass etwas gezahlt ist; dann zählen nur die Konten, die auch ohne Zahlung zählen.
 */
export function jedesSteuerkontoZaehlt(b: Buchung): boolean {
  const saldoAuf = (gehoert: typeof erfolgOderZahlung) => saldo(b.zeilen.filter((z) => gehoert(b.kontenrahmen, z.account)));
  return nurUmgebucht(b) || saldoAuf(istImportGeldkonto) !== 0 || saldoAuf(erfolgOderZahlung) !== 0;
}

interface Vortragssteuer {
  /** Kontenrahmen und Konto */
  konto: string;
  account: string;
  /** Jahr, ab dem eine Umbuchung sie auflösen kann */
  jahr: number;
  /** Im Haben positiv, bei einer Gutschrift negativ */
  betrag: Cents;
}

/** Datum der ersten Zahlung mit Zahlungsbezug je vorgetragener Buchung */
async function ersteZahlung(q: Db | Tx, entryIds: string[]): Promise<Map<string, string>> {
  const s = schema.externalImportSettlements;
  const e = schema.journalEntries;
  const original = alias(schema.externalImports, "original_import");
  const zahlung = alias(schema.externalImports, "zahlung_import");
  const result = new Map<string, string>();
  for (const block of bloecke(entryIds))
    for (const r of await q
      .select({ id: original.entryId, datum: min(e.date) })
      .from(s)
      .innerJoin(original, eq(original.id, s.originalImportId))
      .innerJoin(zahlung, eq(zahlung.id, s.paymentImportId))
      .innerJoin(e, eq(e.id, zahlung.entryId))
      .where(inArray(original.entryId, block))
      .groupBy(original.entryId))
      result.set(r.id!, r.datum!);
  return result;
}

/** Buchungen, die ein Konto berühren; über den Index der Konten, nicht über das ganze Journal */
const mitKonto = (q: Db | Tx, konten: string[]) =>
  inArray(
    schema.journalEntries.id,
    q.select({ id: schema.journalLines.entryId }).from(schema.journalLines).where(inArray(schema.journalLines.account, konten)),
  );

const importiert = eq(schema.journalEntries.sourceType, "import");

/** Zahlungen ohne Zahlungsbezug auf diese Forderungen, die älteste zuerst */
async function zahlungenOhneBezug(q: Db | Tx, forderungen: string[]): Promise<Buchung[]> {
  if (forderungen.length === 0) return [];
  const i = schema.externalImports;
  const s = schema.externalImportSettlements;
  const mitBezug = q.select({ id: i.entryId }).from(s).innerJoin(i, eq(i.id, s.paymentImportId)).where(isNotNull(i.entryId));
  const ohneBezug = await buchungen(q, and(importiert, mitKonto(q, [...new Set(forderungen)]), notInArray(schema.journalEntries.id, mitBezug)));
  return ohneBezug.filter((b) => isExternalSettlementPayment(b.kontenrahmen, b.zeilen));
}

/** Tag der ersten importierten Buchung je Kontenrahmen und Konto */
async function ersterTag(q: Db | Tx, konten: string[]): Promise<Map<string, string>> {
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const zeilen = await q
    .select({ kontenrahmen: e.kontenrahmen, account: l.account, datum: min(e.date) })
    .from(l)
    .innerJoin(e, eq(e.id, l.entryId))
    .where(and(importiert, inArray(l.account, [...new Set(konten)])))
    .groupBy(e.kontenrahmen, l.account);
  return new Map(zeilen.map((z) => [`${z.kontenrahmen}|${z.account}`, z.datum!]));
}

const SALDENVORTRAG = Array.from({ length: 10 }, (_, i) => `900${i}`);

/**
 * Umsatzsteuer aus Saldenvorträgen auf Konten, die nur mit der Zahlung zählen. Mit der Forderung vorgetragen zählt sie ab deren erster
 * Zahlung; nennt keine Zahlung den Vortrag, ab der ersten ohne Zahlungsbezug auf dasselbe Konto. Als Saldo des Steuerkontos allein
 * vorgetragen zählt sie sofort, denn dann sagt das Journal nicht, zu welcher Rechnung sie gehört. Ohne Zahlungsbezug zählen nur Vorträge
 * vom ersten Tag, an dem das Steuerkonto bebucht ist: Spätere wiederholen, was schon im Journal steht, oder schließen es ab.
 */
async function vorgetrageneSteuer(q: Db | Tx): Promise<Vortragssteuer[]> {
  const vortraege = (await buchungen(q, and(importiert, mitKonto(q, SALDENVORTRAG)))).flatMap((b) => {
    const kr = b.kontenrahmen;
    const zaehlt = ohneVorgetrageneUst(b);
    const steuer = b.zeilen.filter((z) => !zaehlt.includes(z) && !mitEuerZeile(kr, z, "sonst") && mitEuerZeile(kr, z, "importZahlung"));
    const forderungen = b.zeilen.map((z) => z.account).filter((account) => istForderungskonto(kr, account));
    return steuer.length > 0 ? [{ b, steuer, forderungen }] : [];
  });
  if (vortraege.length === 0) return [];
  const bezahlt = await ersteZahlung(
    q,
    vortraege.map((v) => v.b.id),
  );
  const beginn = await ersterTag(
    q,
    vortraege.flatMap((v) => v.steuer.map((z) => z.account)),
  );
  const ohneBezug = await zahlungenOhneBezug(
    q,
    vortraege.filter((v) => !bezahlt.has(v.b.id)).flatMap((v) => v.forderungen),
  );
  return vortraege.flatMap(({ b, steuer, forderungen }) => {
    const ohneZahlungsbezug = () =>
      forderungen.length === 0 ? b.date : ohneBezug.find((zahlung) => zahlung.zeilen.some((z) => forderungen.includes(z.account)))?.date;
    return steuer.flatMap((z) => {
      const konto = `${b.kontenrahmen}|${z.account}`;
      const datum = bezahlt.get(b.id) ?? (beginn.get(konto) === b.date ? ohneZahlungsbezug() : undefined);
      return datum ? [{ konto, account: z.account, jahr: kalenderjahr(datum), betrag: z.credit - z.debit }] : [];
    });
  });
}

/**
 * Steuer aus dem Saldenvortrag, die eine Umbuchung in die EÜR bringt, je Buchung als Gegenzeile auf dem vorgetragenen Konto. Die Zahlung
 * einer Rechnung, die nur als Vortrag im Journal steht, zählt nicht (ohneVorgetrageneUst). Bucht die Kanzlei den Erlös nach und die
 * Steuer auf „Umsatzsteuer 19 %“ um, zählt sie deshalb erst dort, nicht schon mit der Zahlung wie bei jeder anderen Rechnung.
 *
 * Die ältesten Umbuchungen eines Kontos lösen zuerst den Vortrag auf, jede nur, was bis zum Ende ihres Jahres bezahlt ist: So ändert eine
 * spätere Zahlung kein früheres Jahr. Weder eine zurückgenommene Umbuchung noch der Jahresabschluss gegen den Saldenvortrag ändern etwas:
 * Die Steuer ist vereinnahmt.
 */
export async function umgebuchteVortragssteuer(q: Db | Tx, year: number): Promise<Map<string, Zeile[]>> {
  const result = new Map<string, Zeile[]>();
  const steuer = (await vorgetrageneSteuer(q)).filter((s) => s.jahr <= year);
  if (steuer.length === 0) return result;
  const konten = [...new Set(steuer.map((s) => s.account))];
  const aufgeloest = new Map<string, Cents>();
  for (const b of await buchungen(q, and(importiert, lt(schema.journalEntries.date, kalenderjahrZeitraum(year + 1).von), mitKonto(q, konten)))) {
    // Rechnung oder Vortrag, oder eine Steuer, die in der Bilanz weiterwandert
    if (b.zeilen.some((z) => offenerPosten(b.kontenrahmen, z)) || !nurUmgebucht(b)) continue;
    for (const z of ohneVorgetrageneUst(b)) {
      const konto = `${b.kontenrahmen}|${z.account}`;
      const bisher = aufgeloest.get(konto) ?? 0;
      const vorgetragen = steuer.filter((s) => s.konto === konto && s.jahr <= kalenderjahr(b.date)).reduce((summe, s) => summe + s.betrag, 0);
      const seite = Math.sign(vorgetragen);
      const betrag = seite * Math.max(0, Math.min(seite * (z.debit - z.credit), seite * (vorgetragen - bisher)));
      if (betrag === 0) continue;
      aufgeloest.set(konto, bisher + betrag);
      const gegenzeile = { account: z.account, debit: Math.max(-betrag, 0), credit: Math.max(betrag, 0), taxCode: z.taxCode };
      result.set(b.id, [...(result.get(b.id) ?? []), gegenzeile]);
    }
  }
  return result;
}
