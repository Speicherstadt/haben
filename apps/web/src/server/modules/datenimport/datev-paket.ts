import { istReverseChargeIn, kalenderjahr, type Kontenrahmen, type ReverseChargeIn } from "@haben/core";
import {
  DatevParseError,
  datevJournal,
  type DatevJournal,
  datevKennungen,
  type DatevRcBuchung,
  type DatevStack,
  generalumkehrOriginale,
  parseDatevBuchungsstapel,
  problemText,
  rcWomit,
} from "@haben/import";
import type { ExternalImport } from "./external-schema.ts";
import { ExternalImportError } from "./external-validation.ts";

/** Fall des § 13b je Buchung (externalId), je Schlüssel und je Automatikkonto, in dieser Reihenfolge; sonst gilt der Vorschlag */
export interface RcFaelle {
  buchungen?: Record<string, ReverseChargeIn>;
  schluessel?: Record<string, ReverseChargeIn>;
  konten?: Record<string, ReverseChargeIn>;
}

export interface DatevPaket {
  paket: ExternalImport;
  /** Alle Buchungen nach § 13b; ohne Fall fehlen sie in `paket` */
  rc: DatevRcBuchung[];
}

/** Grenze des Eingangs (external-schema.ts): Eine Transaktion bucht alles oder nichts */
const MAX_BUCHUNGEN = 10_000;

/** So viele Jahre darf ein Stapel umfassen: Die Vorschau rechnet jedes dazwischen und hält dabei die Sperren des Buchens */
const MAX_JAHRE = 20;

/** So viele Probleme nennt die Meldung, der Rest steht als Anzahl dahinter */
const HOECHSTENS = 20;

/** Ein Stapel der Auswahl, Buchungen und Kennungen aus einer Quelle */
export interface StapelTeil {
  stack: DatevStack;
  quelle: string;
  /** Ohne Angabe wie bei BuchhaltungsButler und der Befehlszeile (datevKennungen) */
  kennungen?: ReadonlyMap<DatevStack["bookings"][number], string>;
  /** Datei im Archiv, wenn die Kennungen nur Zeilen nennen */
  archivdatei?: { datei: string; sha256: string };
}

export interface PaketOptionen {
  rc?: RcFaelle;
  /** Gilt, wenn die Kopfzeile keinen nennt (BuchhaltungsButler lässt das Feld leer); das Anwenden prüft ihn gegen die Firmendaten */
  kontenrahmen?: string;
  /** Kontenrahmen aus den Firmendaten: Weicht der Stapel ab, steht das unter den Problemen */
  firma?: Kontenrahmen;
  ausArchiv?: boolean;
  vortragWeglassen?: (b: DatevStack["bookings"][number]) => boolean;
  vorjahrImArchiv?: (b: DatevStack["bookings"][number]) => boolean;
}

export interface DatevPakete extends Omit<DatevJournal, "entries"> {
  /** Je Quelle ein Paket, ohne die Buchungen nach § 13b, deren Fall noch offen ist */
  pakete: ExternalImport[];
}

/** Pakete des JSON-Eingangs aus DATEV-Buchungsstapeln, auch über mehrere Jahre: je Zeile eine Buchung (`kind: "journal"`) */
export function datevPakete(teile: readonly StapelTeil[], optionen: PaketOptionen): DatevPakete {
  const alle = teile.flatMap((t) => t.stack.bookings);
  anzahlPruefen(alle.length, optionen.ausArchiv);
  zeitraumPruefen(alle);
  // Über alle Stapel: Den Storno per Generalumkehr und die Buchung dazu liefert die Kanzlei oft in zwei Dateien
  const originale = generalumkehrOriginale(alle);
  const kennungen = new Map(teile.flatMap((t) => [...(t.kennungen ?? datevKennungen(t.stack))]));
  const ergebnis: DatevPakete = { pakete: [], rc: [], probleme: [], ausgelassen: [], kostenstellen: [] };
  const jeQuelle = new Map<string, ExternalImport>();
  for (const { stack, quelle, archivdatei } of teile) {
    const kontenrahmen = optionen.firma ?? (stack.header.kontenrahmen || optionen.kontenrahmen);
    if (kontenrahmen !== "SKR03" && kontenrahmen !== "SKR04")
      throw new ExternalImportError("Der Stapel nennt keinen Kontenrahmen: --kontenrahmen SKR03 oder SKR04 angeben.");
    const { entries, ...rest } = datevJournal(stack, { ...optionen, kontenrahmen, kennungen, originale, archivdatei });
    ergebnis.rc.push(...rest.rc);
    ergebnis.probleme.push(...rest.probleme.map((p) => (p.buchung || !archivdatei ? p : { ...p, grund: `${archivdatei.datei}: ${p.grund}` })));
    ergebnis.ausgelassen.push(...rest.ausgelassen);
    ergebnis.kostenstellen.push(...rest.kostenstellen);
    const paket = jeQuelle.get(quelle);
    if (paket) paket.entries.push(...entries);
    else jeQuelle.set(quelle, { version: 2, source: quelle, kontenrahmen, entries });
  }
  return { ...ergebnis, pakete: [...jeQuelle.values()] };
}

export function anzahlPruefen(n: number, ausArchiv = false): void {
  if (n <= MAX_BUCHUNGEN) return;
  throw new ExternalImportError(
    ausArchiv
      ? "Die Auswahl hat mehr als 10.000 Buchungen. Bitte weniger Jahre auf einmal wählen, das älteste zuerst."
      : "Der Stapel hat mehr als 10.000 Buchungen. Bitte je Jahr exportieren und nacheinander buchen, das älteste zuerst.",
  );
}

/** Ein Stapel als Paket, für die Befehlszeile: Probleme lehnen ihn ab */
export function datevPaket(bytes: Uint8Array, quelle: string, rc: RcFaelle = {}, kontenrahmen?: string): DatevPaket {
  const { pakete, rc: rcBuchungen, probleme } = datevPakete([{ stack: stapelLesen(bytes), quelle }], { rc, kontenrahmen });
  if (probleme.length > 0) throw new ExternalImportError(`Der Stapel lässt sich so nicht buchen:\n${gekuerzt(probleme.map(problemText))}`);
  return { paket: pakete[0]!, rc: rcBuchungen };
}

function zeitraumPruefen(bookings: readonly { date: string }[]): void {
  const jahre = bookings.map((b) => kalenderjahr(b.date));
  const erstes = jahre.reduce((a, b) => Math.min(a, b), Infinity);
  const letztes = jahre.reduce((a, b) => Math.max(a, b), -Infinity);
  if (letztes - erstes >= MAX_JAHRE)
    throw new ExternalImportError(
      `Die Belegdaten im Stapel reichen von ${erstes} bis ${letztes}, höchstens ${MAX_JAHRE} Jahre sind möglich. Bitte die Belegdaten prüfen.`,
    );
}

const gekuerzt = (probleme: readonly string[]) =>
  [...probleme.slice(0, HOECHSTENS), ...(probleme.length > HOECHSTENS ? [`Dazu ${probleme.length - HOECHSTENS} weitere.`] : [])].join("\n");

/** Für die Befehlszeile: Ohne Fall und ohne Vorschlag wird nichts gebucht */
export function offeneRcFaelleAblehnen(rc: readonly DatevRcBuchung[]): void {
  const offen = rc.filter((b) => !b.fall);
  if (offen.length === 0) return;
  const zeilen = offen.map((b) => `Buchung ${b.externalId}: § 13b mit ${rcWomit(b)}; eu (Kz 46/47), drittland oder bau (Kz 84/85) mit --rc angeben.`);
  throw new ExternalImportError(`Der Stapel legt nicht jeden Fall des § 13b nahe:\n${gekuerzt(zeilen)}`);
}

export function stapelLesen(bytes: Uint8Array) {
  try {
    return parseDatevBuchungsstapel(bytes, { mehrereJahre: true });
  } catch (error) {
    if (error instanceof DatevParseError) throw new ExternalImportError(error.message);
    throw error;
  }
}

/** `--rc` der Befehlszeile: je Schlüssel (`511=drittland`), je Automatikkonto (`konto:3125=drittland`) oder je Buchung (`2026/840=eu`) */
export function rcAngaben(angaben: readonly string[]): RcFaelle {
  const schluessel: Record<string, ReverseChargeIn> = {};
  const buchungen: Record<string, ReverseChargeIn> = {};
  const konten: Record<string, ReverseChargeIn> = {};
  for (const angabe of angaben.flatMap((a) => a.split(","))) {
    const [ziel, fall] = angabe.trim().split("=");
    if (!ziel || !istReverseChargeIn(fall))
      throw new ExternalImportError(`--rc „${angabe}“: erwartet Schlüssel, konto:Konto oder Jahr/Buchung, dann =eu, =drittland oder =bau.`);
    if (ziel.startsWith("konto:")) konten[ziel.slice(6)] = fall;
    else if (ziel.includes("/")) buchungen[ziel] = fall;
    else schluessel[ziel.replace(/^0+/, "")] = fall;
  }
  return { schluessel, buchungen, konten };
}
