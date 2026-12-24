import { istReverseChargeIn, kalenderjahr, type ReverseChargeIn } from "@haben/core";
import { DatevParseError, datevJournal, type DatevRcBuchung, parseDatevBuchungsstapel, rcWomit } from "@haben/import";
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

/**
 * Paket des JSON-Eingangs aus einem DATEV-Buchungsstapel, auch über mehrere Jahre: je Zeile eine Buchung
 * (`kind: "journal"`). Der Kontenrahmen kommt aus der Kopfzeile, sonst aus `kontenrahmen` (BuchhaltungsButler lässt das
 * Feld leer); das Anwenden prüft ihn gegen die Firmendaten.
 */
export function datevPaket(bytes: Uint8Array, quelle: string, rc: RcFaelle = {}, kontenrahmen?: string): DatevPaket {
  const stack = stapelLesen(bytes);
  const rahmen = stack.header.kontenrahmen || kontenrahmen;
  if (rahmen !== "SKR03" && rahmen !== "SKR04") throw new ExternalImportError("Der Stapel nennt keinen Kontenrahmen: --kontenrahmen SKR03 oder SKR04 angeben.");
  if (stack.bookings.length > MAX_BUCHUNGEN)
    throw new ExternalImportError("Der Stapel hat mehr als 10.000 Buchungen. Bitte je Jahr exportieren und nacheinander buchen, das älteste zuerst.");
  zeitraumPruefen(stack.bookings);
  const { entries, rc: rcBuchungen, probleme } = datevJournal(stack, { kontenrahmen: rahmen, rc });
  if (probleme.length > 0) throw new ExternalImportError(`Der Stapel lässt sich so nicht buchen:\n${gekuerzt(probleme)}`);
  return { paket: { version: 2, source: quelle, kontenrahmen: rahmen, entries }, rc: rcBuchungen };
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

function stapelLesen(bytes: Uint8Array) {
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
