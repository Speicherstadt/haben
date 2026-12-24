import { personenkontoRolle, REVERSE_CHARGE_IN, type ReverseChargeIn } from "@haben/core";
import { datevInfo } from "./buchhaltungsbutler/datev-info.ts";
import type { Kontenrahmen } from "./datev-konten.ts";
import type { DatevSteuersatz } from "./datev-automatikkonten.ts";
import { stapelJeWirtschaftsjahr } from "./datev-mehrjahr.ts";
import { datevZeilen } from "./datev-steuer.ts";
import type { DatevBooking, DatevStack } from "./datev.ts";
import { type DatevRcBuchung, datevRcBuchung, rcGrundstueck } from "./datev-rc.ts";

/*
 * Ein DATEV-Buchungsstapel als Buchungen fürs Journal (`kind: "journal"` des JSON-Eingangs, docs/belegimport.md): je Zeile
 * eine Buchung, die Steuer so abgeteilt, wie DATEV sie bucht (datevZeilen). Die Bemessungsgrundlage trägt den
 * Steuerschlüssel, aus dem die Voranmeldung ihre Kennzahl nimmt (journal-kennzahlen.ts in @haben/core).
 */

export interface DatevJournalOptionen {
  kontenrahmen: Kontenrahmen;
  /**
   * Fall je Buchung (externalId), § 13b-Schlüssel (ohne führende Nullen) oder Automatikkonto, in dieser Reihenfolge; sonst
   * gilt der Vorschlag aus dem Stapel (datev-rc.ts).
   */
  rc?: { buchungen?: Record<string, ReverseChargeIn>; schluessel?: Record<string, ReverseChargeIn>; konten?: Record<string, ReverseChargeIn> };
}

export interface DatevJournalZeile {
  account: string;
  debit: number;
  credit: number;
  taxCode: DatevSteuercode | null;
}

/** Steuerschlüssel des Journals (journal-kennzahlen.ts), die ein DATEV-Stapel ergibt */
export type DatevSteuercode = "USt19" | "USt7" | "VSt19" | "VSt7" | "IGE19" | "IGE7" | (typeof REVERSE_CHARGE_IN)[ReverseChargeIn]["code"];

export interface DatevJournalBuchung {
  kind: "journal";
  externalId: string;
  date: string;
  description: string;
  lines: DatevJournalZeile[];
  evidence: Record<string, unknown>;
}

export interface DatevJournal {
  /** Ohne die Buchungen nach § 13b, deren Fall noch offen ist */
  entries: DatevJournalBuchung[];
  rc: DatevRcBuchung[];
  /** Was sich nicht buchen lässt, je Buchung; nicht leer heißt: nichts übernehmen */
  probleme: string[];
}

/** Saldenvorträge (SKR03 und SKR04 9000 bis 9009) bucht die Eröffnung in Haben, nicht der Stapel */
const SALDENVORTRAG = /^900\d$/;

export function datevJournal(stack: DatevStack, optionen: DatevJournalOptionen): DatevJournal {
  const { kontenrahmen } = optionen;
  const probleme: string[] = [];
  if (stack.header.kontenrahmen && stack.header.kontenrahmen !== kontenrahmen) {
    return { entries: [], rc: [], probleme: [`Der Stapel ist im Kontenrahmen ${stack.header.kontenrahmen}, eingestellt ist ${kontenrahmen}.`] };
  }
  const jahrVon = new Map(stapelJeWirtschaftsjahr(stack).flatMap((s) => s.bookings.map((b) => [b, s.jahr] as const)));
  const entries: DatevJournalBuchung[] = [];
  const rcBuchungen: DatevRcBuchung[] = [];
  const ids = new Set<string>();
  for (const b of stack.bookings) {
    const externalId = externalIdOf(b, jahrVon.get(b)!);
    const wo = `Buchung ${externalId} (Zeile ${b.row})`;
    if (ids.has(externalId)) probleme.push(`${wo}: Kennung doppelt im Stapel.`);
    ids.add(externalId);
    const fehler = nichtUebernehmbar(b);
    if (fehler) {
      probleme.push(`${wo}: ${fehler}`);
      continue;
    }
    const { zeilen, hinweis } = datevZeilen({ ...b, accountLength: stack.header.accountLength }, kontenrahmen);
    if (hinweis) {
      probleme.push(
        `${wo}: Steuer nicht eindeutig (${hinweis.art === "konto" ? `Automatik von Konto ${hinweis.konto}` : `Steuerschlüssel ${hinweis.schluessel}`}).`,
      );
      continue;
    }
    // Haben kennt Personenkonten fünfstellig (personenkontoRolle); ein längeres hätte in Abschluss und Voranmeldung keine Rolle
    const person = zeilen.find((z) => z.person && personenkontoRolle(z.account) === null);
    if (person) {
      probleme.push(`${wo}: Personenkonto ${person.account}; übernommen werden nur fünfstellige Personenkonten (Sachkontenlänge 4).`);
      continue;
    }
    if (mitGesenktenSaetzen(b) && zeilen.some((z) => z.satz)) {
      probleme.push(`${wo}: Vom 01.07. bis 31.12.2020 galten 16 und 5 % (§ 28 Abs. 1 und 2 UStG); der Import rechnet nur mit 19 und 7 %.`);
      continue;
    }
    // Bemessungsgrundlage des § 13b; mit Automatik auf beiden Seiten trägt jede Seite ihren eigenen Satz
    const rcKonto = zeilen.find((z) => z.satz?.art === "13b" && !z.steuer)?.account;
    const rc = rcKonto === undefined ? null : mitFall(datevRcBuchung(b, externalId, rcKonto), optionen.rc);
    if (rc && rcGrundstueck(rc)) {
      probleme.push(`${wo}: ${rcWomit(rc)} steht für Umsätze nach dem Grunderwerbsteuergesetz (§ 13b Abs. 2 Nr. 3 UStG, Kz 73/74); die bucht Haben nicht.`);
      continue;
    }
    if (rc) rcBuchungen.push(rc);
    if (rc && !rc.fall) continue;
    entries.push({
      kind: "journal",
      externalId,
      date: b.date,
      description: (b.text.trim() || `Buchung ${externalId}`).slice(0, 2000),
      lines: zeilen
        .filter((z) => z.saldo !== 0)
        .map((z) => ({
          account: z.account,
          debit: Math.max(z.saldo, 0),
          credit: Math.max(-z.saldo, 0),
          // Bemessungsgrundlage und Steuerzeilen: Bei § 13b entscheidet der Schlüssel an der Steuer zwischen Kz 47 und 85
          taxCode: z.satz ? steuerschluessel(z.satz, rc?.fall) : null,
        })),
      evidence: {
        // Ohne Zeile: Ein neuer Export mit einer Buchung davor ließe die Buchung sonst als verändert gelten
        datev: { buSchluessel: b.buKey, belegfeld1: b.voucherField1, belegfeld2: b.voucherField2, beleglink: b.documentLink },
        beleginfo: datevInfo(b.raw),
      },
    });
  }
  return { entries, rc: rcBuchungen, probleme };
}

const mitFall = (b: Omit<DatevRcBuchung, "fall">, angaben: DatevJournalOptionen["rc"]): DatevRcBuchung => ({
  ...b,
  fall: angabe(angaben?.buchungen, b.externalId) ?? angabe(b.womit.art === "schluessel" ? angaben?.schluessel : angaben?.konten, b.womit.wert) ?? b.vorschlag,
});

/** Die Kennung kommt aus der Datei und kann „constructor“ heißen */
const angabe = (angaben: Record<string, ReverseChargeIn> | undefined, name: string) => (angaben && Object.hasOwn(angaben, name) ? angaben[name] : undefined);

export const rcWomit = ({ womit }: Pick<DatevRcBuchung, "womit">) => `${womit.art === "schluessel" ? "Schlüssel" : "Automatikkonto"} ${womit.wert}`;

/** Der Satz richtet sich nach der Leistung; ohne „Leistungsdatum“ (TTMMJJJJ) nimmt DATEV das Belegdatum */
function mitGesenktenSaetzen(b: DatevBooking): boolean {
  const leistung = /^(\d{2})(\d{2})(\d{4})$/.exec((b.raw.Leistungsdatum ?? "").trim());
  const datum = leistung ? `${leistung[3]}-${leistung[2]}-${leistung[1]}` : b.date;
  return datum >= "2020-07-01" && datum <= "2020-12-31";
}

function nichtUebernehmbar(b: DatevBooking): string | null {
  if (b.amount === 0) return "Betrag 0.";
  if (b.currency && b.currency !== "EUR") return `Währung ${b.currency}; übernommen wird nur Euro.`;
  if ((b.raw["Generalumkehr (GU)"] ?? "").trim() === "1") return "Generalumkehr; bitte als Gegenbuchung exportieren.";
  if (b.costCenter1 || b.costCenter2) return "Kostenstellen übernimmt der Import nicht.";
  if (SALDENVORTRAG.test(b.account) || SALDENVORTRAG.test(b.contraAccount)) return "Saldenvortrag; den bucht die Eröffnung in Haben.";
  return null;
}

/** Buchungsnummer aus der Beleginfo (BuchhaltungsButler), sonst die Buchungs-GUID, sonst die Zeile im Stapel */
function externalIdOf(b: DatevBooking, jahr: number): string {
  const nummer = datevInfo(b.raw).Buchungsnummer?.trim();
  if (nummer) return `${jahr}/${nummer}`;
  const guid = b.raw["Buchungs GUID"]?.trim();
  return guid ? guid : `${jahr}/zeile-${b.row}`;
}

function steuerschluessel(satz: DatevSteuersatz, fall: ReverseChargeIn | null | undefined): DatevSteuercode {
  // datev-steuerschluessel.ts kennt nur 19 und 7 %
  const voll = satz.rate === 1900;
  if (satz.art === "ust") return voll ? "USt19" : "USt7";
  if (satz.art === "vorsteuer") return voll ? "VSt19" : "VSt7";
  if (satz.art === "ige") return voll ? "IGE19" : "IGE7";
  // Buchungen ohne Fall sind vorher ausgesondert
  return REVERSE_CHARGE_IN[fall!].code;
}
