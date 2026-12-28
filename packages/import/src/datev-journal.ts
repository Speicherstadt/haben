import { personenkontoRolle, REVERSE_CHARGE_IN, type ReverseChargeIn } from "@haben/core";
import { datevInfo } from "./buchhaltungsbutler/datev-info.ts";
import type { Kontenrahmen } from "./datev-konten.ts";
import type { DatevSteuersatz } from "./datev-automatikkonten.ts";
import { stapelJeWirtschaftsjahr } from "./datev-mehrjahr.ts";
import { type DatevZeile, datevZeilen } from "./datev-steuer.ts";
import type { DatevBooking, DatevStack } from "./datev.ts";
import { generalumkehrOriginale } from "./datev-generalumkehr.ts";
import { type DatevProblem, istSaldenvortrag, problemZu } from "./datev-journal-problem.ts";
import { type DatevRcBuchung, datevRcBuchung, rcGrundstueck } from "./datev-rc.ts";

/*
 * Ein DATEV-Buchungsstapel als Buchungen fürs Journal (`kind: "journal"` des JSON-Eingangs, docs/belegimport.md): je Zeile
 * eine Buchung, die Steuer so abgeteilt, wie DATEV sie bucht (datevZeilen). Die Bemessungsgrundlage trägt den
 * Steuerschlüssel, aus dem die Voranmeldung ihre Kennzahl nimmt (journal-kennzahlen.ts in @haben/core).
 */

/** Fall des § 13b je Buchung (externalId), Schlüssel (ohne führende Nullen) oder Automatikkonto, in dieser Reihenfolge; sonst gilt der Vorschlag */
export interface DatevRcFaelle {
  buchungen?: Record<string, ReverseChargeIn>;
  schluessel?: Record<string, ReverseChargeIn>;
  konten?: Record<string, ReverseChargeIn>;
}

export interface DatevJournalOptionen {
  kontenrahmen: Kontenrahmen;
  rc?: DatevRcFaelle;
  /** Kennung je Buchung, wenn der Aufrufer sie vergibt; sonst datevKennungen */
  kennungen?: ReadonlyMap<DatevBooking, string>;
  /** Stornierte Buchung je Generalumkehr, wenn sie in einem anderen Stapel der Auswahl stehen kann; sonst aus diesem Stapel */
  originale?: ReadonlyMap<DatevBooking, DatevBooking | null>;
  /**
   * Der Stapel liegt im Archiv und lässt sich nicht neu exportieren: Buchungen mit Betrag 0 bleiben weg, Kostenstellen gehen in
   * den Herkunftsnachweis. Beides ändert keine Zahl und steht in `ausgelassen` bzw. `kostenstellen`.
   */
  ausArchiv?: boolean;
  /** Datei im Archiv, wenn die Kennung nur eine Zeile nennt: steht dann mit Zeile und Betrag im Herkunftsnachweis */
  archivdatei?: { datei: string; sha256: string };
  /** Ob der Saldenvortrag wegbleibt, weil Haben selbst vorträgt; sonst ist er ein Problem */
  vortragWeglassen?: (b: DatevBooking) => boolean;
  /** Ob das Vorjahr ungebucht im Archiv liegt: Dazugewählt trägt Haben daraus vor, eine Eröffnung sperrte es */
  vorjahrImArchiv?: (b: DatevBooking) => boolean;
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
  /** Was sich nicht buchen lässt; nicht leer heißt: nichts übernehmen */
  probleme: DatevProblem[];
  /** Bewusst nicht gebucht, siehe `ausArchiv` und `vortragWeglassen` */
  ausgelassen: { art: "vortrag" | "betrag0"; buchung: DatevBooking }[];
  /** Gebuchte Buchungen, deren Kostenstelle nur im Herkunftsnachweis steht */
  kostenstellen: DatevBooking[];
}

export function datevJournal(stack: DatevStack, optionen: DatevJournalOptionen): DatevJournal {
  const { kontenrahmen } = optionen;
  const journal: DatevJournal = { entries: [], rc: [], probleme: [], ausgelassen: [], kostenstellen: [] };
  if (stack.header.kontenrahmen && stack.header.kontenrahmen !== kontenrahmen) {
    const grund = `Der Stapel ist im Kontenrahmen ${stack.header.kontenrahmen}, eingestellt ist ${kontenrahmen}.`;
    journal.probleme.push({
      buchung: null,
      grund,
      abhilfe: `Hier passt nur ein Stapel im Kontenrahmen ${kontenrahmen}. Prüfe den Kontenrahmen in den Firmendaten.`,
    });
    return journal;
  }
  const kennungen = optionen.kennungen ?? datevKennungen(stack);
  const originale = optionen.originale ?? generalumkehrOriginale(stack.bookings);
  const ids = new Set<string>();
  for (const b of stack.bookings) {
    const externalId = kennungen.get(b)!;
    if (ids.has(externalId))
      journal.probleme.push(problemZu(b, externalId, "Kennung doppelt im Stapel.", "Exportiere den Stapel neu, jede Buchung mit eigener Nummer."));
    ids.add(externalId);
    const vortrag = istSaldenvortrag(b, stack.header.accountLength || 4);
    if (vortrag && optionen.vortragWeglassen?.(b)) journal.ausgelassen.push({ art: "vortrag", buchung: b });
    else if (b.amount === 0 && optionen.ausArchiv) journal.ausgelassen.push({ art: "betrag0", buchung: b });
    else {
      const ergebnis = vortrag
        ? vortragHindernis(optionen.vorjahrImArchiv?.(b) ?? false)
        : eineBuchung(b, stack.header.accountLength, { externalId, original: originale.get(b), kennungen, optionen });
      if ("grund" in ergebnis) journal.probleme.push(problemZu(b, externalId, ergebnis.grund, ergebnis.abhilfe));
      else {
        if (ergebnis.rc) journal.rc.push(ergebnis.rc);
        if (ergebnis.entry) journal.entries.push(ergebnis.entry);
        if (ergebnis.entry && (b.costCenter1 || b.costCenter2)) journal.kostenstellen.push(b);
      }
    }
  }
  return journal;
}

type Hindernis = Pick<DatevProblem, "grund" | "abhilfe">;
interface Kontext {
  externalId: string;
  /** Bei einer Generalumkehr die stornierte Buchung, null ohne Fund */
  original: DatevBooking | null | undefined;
  kennungen: ReadonlyMap<DatevBooking, string>;
  optionen: DatevJournalOptionen;
}

const NUR_ARCHIV = "Lass dieses Jahr im Archiv und buche erst die Jahre danach.";
/** Einen archivierten Stapel ersetzt kein neuer Export: Das Archiv lehnt überschneidende Zeiträume ab */
const neuExportieren = (ausArchiv: boolean, rat: string) => (ausArchiv ? NUR_ARCHIV : rat);

const vortragHindernis = (vorjahrImArchiv: boolean): Hindernis => ({
  grund: "Saldenvortrag; den bucht die Eröffnung in Haben.",
  abhilfe: vorjahrImArchiv
    ? "Wähle das Vorjahr dazu, es liegt schon im Archiv; dann trägt Haben die Bestände selbst vor."
    : "Buche die Anfangsbestände zuerst unter Buchungen mit „Buchung erfassen › Eröffnungsbuchung“, in den Folgejahren trägt Haben selbst vor.",
});

/** Eine Zeile des Stapels als Buchung; ohne `entry`, solange der Fall des § 13b offen ist */
function eineBuchung(
  b: DatevBooking,
  accountLength: number,
  { externalId, original, kennungen, optionen }: Kontext,
): Hindernis | { rc: DatevRcBuchung | null; entry: DatevJournalBuchung | null } {
  const { kontenrahmen, ausArchiv = false } = optionen;
  const fehler = nichtUebernehmbar(b, original, ausArchiv);
  if (fehler) return fehler;
  const { zeilen, hinweis } = datevZeilen({ ...b, accountLength }, kontenrahmen);
  if (hinweis)
    return {
      grund: `Steuer nicht eindeutig (${hinweis.art === "konto" ? `Automatik von Konto ${hinweis.konto}` : `Steuerschlüssel ${hinweis.schluessel}`}).`,
      abhilfe: neuExportieren(
        ausArchiv,
        "Frag deine Steuerberatung, welche Steuer gemeint ist, und lass die Buchung mit einem üblichen Schlüssel exportieren.",
      ),
    };
  // Haben kennt Personenkonten fünfstellig (personenkontoRolle); ein längeres hätte in Abschluss und Voranmeldung keine Rolle
  const person = zeilen.find((z) => z.person && personenkontoRolle(z.account) === null);
  if (person)
    return {
      grund: `Personenkonto ${person.account}; übernommen werden nur fünfstellige Personenkonten (Sachkontenlänge 4).`,
      abhilfe: neuExportieren(ausArchiv, "Lass den Stapel mit Sachkontenlänge 4 exportieren."),
    };
  if (mitGesenktenSaetzen(b) && zeilen.some((z) => z.satz))
    return {
      grund: "Vom 01.07. bis 31.12.2020 galten 16 und 5 % (§ 28 Abs. 1 und 2 UStG); der Import rechnet nur mit 19 und 7 %.",
      abhilfe: NUR_ARCHIV,
    };
  // Bemessungsgrundlage des § 13b; mit Automatik auf beiden Seiten trägt jede Seite ihren eigenen Satz
  const rcKonto = zeilen.find((z) => z.satz?.art === "13b" && !z.steuer)?.account;
  // Eine Generalumkehr folgt dem Fall der Buchung, die sie aufhebt; gewählt wird er nur dort
  const rc = rcKonto === undefined ? null : mitFall(datevRcBuchung(original ?? b, original ? kennungen.get(original)! : externalId, rcKonto), optionen.rc);
  if (rc && rcGrundstueck(rc))
    return {
      grund: `${rcWomit(rc)} steht für Umsätze nach dem Grunderwerbsteuergesetz (§ 13b Abs. 2 Nr. 3 UStG, Kz 73/74); die bucht Haben nicht.`,
      abhilfe: "Lass dieses Jahr im Archiv; Haben meldet diese Kennzahlen nicht.",
    };
  const entry =
    rc && !rc.fall
      ? null
      : journalBuchung(b, externalId, zeilen, { fall: rc?.fall, storniert: original ? kennungen.get(original)! : null, archivdatei: optionen.archivdatei });
  return { rc: original ? null : rc, entry };
}

function journalBuchung(
  b: DatevBooking,
  externalId: string,
  zeilen: readonly DatevZeile[],
  { fall, storniert, archivdatei }: { fall: ReverseChargeIn | null | undefined; storniert: string | null; archivdatei: DatevJournalOptionen["archivdatei"] },
): DatevJournalBuchung {
  const text = b.text.trim() || (archivdatei ? `Buchung aus Zeile ${b.row}` : `Buchung ${externalId}`);
  const kostenstellen = [b.costCenter1, b.costCenter2].filter(Boolean);
  return {
    kind: "journal",
    externalId,
    date: b.date,
    description: (storniert ? `Generalumkehr: ${text}` : text).slice(0, 2000),
    lines: zeilen
      .filter((z) => z.saldo !== 0)
      .map((z) => ({
        account: z.account,
        debit: Math.max(z.saldo, 0),
        credit: Math.max(-z.saldo, 0),
        // Bemessungsgrundlage und Steuerzeilen: Bei § 13b entscheidet der Schlüssel an der Steuer zwischen Kz 47 und 85
        taxCode: z.satz ? steuerschluessel(z.satz, fall) : null,
      })),
    evidence: {
      // Ohne Zeile: Ein neuer Export mit einer Buchung davor ließe die Buchung sonst als verändert gelten
      datev: { buSchluessel: b.buKey, belegfeld1: b.voucherField1, belegfeld2: b.voucherField2, beleglink: b.documentLink },
      beleginfo: datevInfo(b.raw),
      ...(storniert && { generalumkehr: storniert }),
      ...(archivdatei && { archiv: { ...archivdatei, zeile: b.row, betrag: b.amount } }),
      ...(kostenstellen.length > 0 && { kostenstellen }),
    },
  };
}

const mitFall = (b: Omit<DatevRcBuchung, "fall">, angaben: DatevRcFaelle | undefined): DatevRcBuchung => ({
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

function nichtUebernehmbar(b: DatevBooking, original: DatevBooking | null | undefined, ausArchiv: boolean): Hindernis | null {
  if (b.amount === 0) return { grund: "Betrag 0.", abhilfe: "Exportiere ohne diese Buchung, sie ändert keinen Saldo." };
  if (b.currency && b.currency !== "EUR")
    return {
      grund: `Währung ${b.currency}; übernommen wird nur Euro.`,
      abhilfe: neuExportieren(ausArchiv, "Lass die Buchung mit dem Betrag in Euro exportieren."),
    };
  if (original === null)
    return {
      grund: "Generalumkehr, aber die aufgehobene Buchung fehlt in der Auswahl.",
      abhilfe: neuExportieren(ausArchiv, "Nimm den Stapel mit der ursprünglichen Buchung dazu, oder lass den Storno als normale Gegenbuchung exportieren."),
    };
  if (!ausArchiv && (b.costCenter1 || b.costCenter2)) return { grund: "Kostenstellen übernimmt der Import nicht.", abhilfe: "Exportiere ohne Kostenstellen." };
  return null;
}

/** Kennung je Buchung, wie sie BuchhaltungsButler und die Befehlszeile vergeben */
export function datevKennungen(stack: DatevStack): Map<DatevBooking, string> {
  return new Map(stapelJeWirtschaftsjahr(stack).flatMap((s) => s.bookings.map((b) => [b, externalIdOf(b, s.jahr)] as const)));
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
