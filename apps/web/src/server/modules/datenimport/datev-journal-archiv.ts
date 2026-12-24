import { gewinnermittlungImJahr, kalenderjahr, wirtschaftsjahrNummer } from "@haben/core";
import { datevInfo, datevKennungen, type DatevStack } from "@haben/import";
import { and, count, eq, gte, lt, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { archivStapel, stapelTage } from "../archiv/index.ts";
import { activeOpenings, ledgerRange } from "../buchhaltung/index.ts";
import { type Company, loadCompany } from "../stammdaten/index.ts";
import { BHB_QUELLE } from "./bhb-journal.ts";
import { type JournalAuswahl, journalBuchenVorbereiten, type JournalFaelle, journalVorschau } from "./datev-journal.ts";
import { anzahlPruefen, type DatevPakete, type StapelTeil } from "./datev-paket.ts";
import { ExternalImportError } from "./external-validation.ts";

/*
 * Buchungsstapel aus dem Archiv ins Journal buchen, je Geschäftsjahr alle Dateien zusammen. Im Archiv liegt jeder Stapel
 * unverändert und jeder Zeitraum nur einmal, gleich aus welchem Programm; Prüfsumme und Zeile ergeben deshalb eine feste
 * Kennung. Buchungen mit Nummer von BuchhaltungsButler behalten Quelle und Kennung ihres eigenen Imports, damit Haben sie
 * dort wie hier wiedererkennt.
 */

export const ARCHIV_QUELLE = "DATEV-Stapel im Archiv";

/** Genug für eine eindeutige Kennung; die ganze Prüfsumme steht im Herkunftsnachweis */
const KENNUNG_LAENGE = 16;

export interface ArchivJahr {
  jahr: number;
  buchungen: number;
  gebucht: number;
}

/** Geschäftsjahre mit Stapel im Archiv und wie viele Buchungen aus DATEV-Stapeln schon im Journal stehen */
export async function archivJournalStand(): Promise<ArchivJahr[]> {
  const { wirtschaftsjahrBeginn } = await loadCompany();
  const [e, x] = [schema.journalEntries, schema.externalImports];
  const [tage, gebucht] = await Promise.all([
    stapelTage(),
    db
      .select({ date: e.date, n: count() })
      .from(x)
      .innerJoin(e, eq(e.id, x.entryId))
      .where(sql`${x.kind} = 'journal' and ${x.payload}->'evidence' ? 'datev'`)
      .groupBy(e.date),
  ]);
  const jeJahr = (zeilen: { date: string; n: number }[]) => {
    const summen = new Map<number, number>();
    for (const { date, n } of zeilen) {
      const jahr = wirtschaftsjahrNummer(date, wirtschaftsjahrBeginn);
      summen.set(jahr, (summen.get(jahr) ?? 0) + n);
    }
    return summen;
  };
  const imJournal = jeJahr(gebucht);
  return [...jeJahr(tage)].sort(([a], [b]) => a - b).map(([jahr, buchungen]) => ({ jahr, buchungen, gebucht: imJournal.get(jahr) ?? 0 }));
}

export const archivJournalVorschau = async (actor: string, jahre: number[], faelle: JournalFaelle) => journalVorschau(actor, await auswahl(jahre), faelle);

export async function archivJournalBuchen(actor: string, jahre: number[], angaben: { faelle: JournalFaelle; pruefwert: string }) {
  const buchen = await journalBuchenVorbereiten(await auswahl(jahre), angaben);
  return buchen(actor);
}

async function auswahl(gewaehlt: number[]): Promise<JournalAuswahl> {
  const jahre = [...new Set(gewaehlt)].sort((a, b) => a - b);
  const company = await loadCompany();
  const beginnMonat = company.wirtschaftsjahrBeginn;
  const jahrVon = (date: string) => wirtschaftsjahrNummer(date, beginnMonat);
  // Vor dem Laden: Ein großes Archiv passte sonst ganz in den Speicher, nur um abgelehnt zu werden
  anzahlPruefen(
    (await stapelTage()).reduce((summe, { date, n }) => (jahre.includes(jahrVon(date)) ? summe + n : summe), 0),
    true,
  );
  const dateien = await archivStapel(beginnMonat, jahre);
  const vorhanden = new Set(dateien.flatMap((d) => d.stack.bookings.map((b) => jahrVon(b.date))));
  const fehlt = jahre.filter((j) => !vorhanden.has(j));
  if (jahre.length === 0 || fehlt.length > 0) throw new ExternalImportError(`Für ${fehlt.join(", ") || "die Auswahl"} liegt kein Buchungsstapel im Archiv.`);
  const traegtVor = await vortragVonHaben(company, jahre);
  const ungebucht = (await archivJournalStand()).filter((j) => j.gebucht === 0 && j.jahr < jahre.at(-1)! && !jahre.includes(j.jahr)).map((j) => j.jahr);
  return {
    teile: dateien.flatMap(({ sha256, filename, stack }) => stapelTeile(stack, { datei: filename, sha256 })),
    eingaben: [jahre, dateien.map((d) => d.sha256)],
    ausArchiv: true,
    vortragWeglassen: (b) => traegtVor.has(jahrVon(b.date)),
    vorjahrImArchiv: (b) => ungebucht.includes(jahrVon(b.date) - 1),
    hinweise: (pakete) => [...ohneVorjahr(company, jahre.at(-1)!, ungebucht), ...hinweise(company, pakete, jahrVon)],
  };
}

const mitNummer = (b: DatevStack["bookings"][number]) => /^\d+$/.test(datevInfo(b.raw).Buchungsnummer?.trim() ?? "");

function stapelTeile(stack: DatevStack, archivdatei: { datei: string; sha256: string }): StapelTeil[] {
  const nurZeile = stack.bookings.filter((b) => !mitNummer(b));
  const nummeriert = { ...stack, bookings: stack.bookings.filter(mitNummer) };
  return [
    { stack: nummeriert, quelle: BHB_QUELLE, kennungen: datevKennungen(nummeriert) },
    {
      stack: { ...stack, bookings: nurZeile },
      quelle: ARCHIV_QUELLE,
      kennungen: new Map(nurZeile.map((b) => [b, `${archivdatei.sha256.slice(0, KENNUNG_LAENGE)}/zeile-${b.row}`])),
      archivdatei,
    },
  ].filter((t) => t.stack.bookings.length > 0);
}

/**
 * Jahre, deren Saldenvorträge wegbleiben, sonst stünden die Bestände doppelt: Haben trägt sie aus dem gebuchten oder
 * mitgewählten Vorjahr vor, oder eine Eröffnungsbuchung hat sie gebucht. Die EÜR kennt keinen Vortrag.
 */
async function vortragVonHaben(company: Company, jahre: readonly number[]): Promise<Set<number>> {
  const e = schema.journalEntries;
  const beginnMonat = company.wirtschaftsjahrBeginn;
  const eroeffnungen = await activeOpenings(db);
  const ergebnis = new Set<number>();
  for (const jahr of jahre) {
    const { from } = ledgerRange({ beginnMonat }, jahr);
    const vorjahr = ledgerRange({ beginnMonat }, jahr - 1);
    const [gebucht] = await db
      .select({ id: e.id })
      .from(e)
      .where(and(gte(e.date, vorjahr.from), lt(e.date, from)))
      .limit(1);
    const eroeffnet = eroeffnungen.some((o) => o.date === from);
    if (gewinnermittlungImJahr(company, jahr) !== "bilanz" || jahre.includes(jahr - 1) || gebucht || eroeffnet) ergebnis.add(jahr);
  }
  return ergebnis;
}

/** Die Bilanz trägt aus den Vorjahren vor; nachgeholt ändert ein älteres Jahr die Zahlen des späteren */
const ohneVorjahr = (company: Company, letztes: number, ungebucht: readonly number[]): string[] =>
  ungebucht.length > 0 && gewinnermittlungImJahr(company, letztes) === "bilanz"
    ? [
        `Im Archiv, aber nicht gebucht: ${ungebucht.join(", ")}. Buche ältere Jahre zuerst oder zusammen mit den neueren, sonst fehlen ihre Bestände in der Bilanz.`,
      ]
    : [];

function hinweise(company: Company, { ausgelassen, kostenstellen }: DatevPakete, jahrVon: (date: string) => number): string[] {
  const vortrag = jeJahr(ausgelassen.filter((a) => a.art === "vortrag").map((a) => jahrVon(a.buchung.date)));
  const ohneBetrag = jeJahr(ausgelassen.filter((a) => a.art === "betrag0").map((a) => kalenderjahr(a.buchung.date)));
  return [
    ...[...vortrag].map(([jahr, n]) =>
      gewinnermittlungImJahr(company, jahr) === "bilanz"
        ? `${jahr}: ${anzahl(n, "Saldenvortrag", "Saldenvorträge")} aus dem Stapel bucht Haben nicht, weil es die Bestände selbst vorträgt. Vergleiche Aktiva und Passiva mit der Bilanz.`
        : `${jahr}: ${anzahl(n, "Saldenvortrag", "Saldenvorträge")} aus dem Stapel bucht Haben nicht, die EÜR kennt keine Anfangsbestände.`,
    ),
    ...[...ohneBetrag].map(([jahr, n]) => `${jahr}: ${anzahl(n, "Buchung", "Buchungen")} mit Betrag 0 bucht Haben nicht.`),
    ...(kostenstellen.length > 0
      ? [
          `${anzahl(kostenstellen.length, "Buchung trägt", "Buchungen tragen")} eine Kostenstelle. Sie bleibt im Archiv und im Herkunftsnachweis, in den Auswertungen nach Kostenstellen fehlt sie.`,
        ]
      : []),
  ];
}

const anzahl = (n: number, einzahl: string, mehrzahl: string) => `${n} ${n === 1 ? einzahl : mehrzahl}`;

function jeJahr(jahre: readonly number[]): Map<number, number> {
  const summen = new Map<number, number>();
  for (const jahr of jahre) summen.set(jahr, (summen.get(jahr) ?? 0) + 1);
  return summen;
}
