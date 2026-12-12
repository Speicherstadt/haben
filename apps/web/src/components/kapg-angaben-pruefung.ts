import { type Cents, formatDecimal, parseEuro } from "@haben/core";
import { parseAnteil } from "../lib/anteil.ts";
import { datumFehler, type FieldErrors } from "../lib/use-submit-check.ts";
import type { Person } from "./KapgAnteilseigner.tsx";

/*
 * Prüfung der Angaben zu den Erklärungen einer GmbH oder UG (KapgAngaben.tsx, #1277): je Feld und Zeile eine Meldung,
 * mit den Grenzen von kapgErklaerungSchema und saveKapgErklaerungAngaben (server/modules/koerperschaft/koerperschaft.ts).
 * Die Summe der Anteile prüft weiter der Server; sie gehört zu keinem einzelnen Feld.
 */

export type Vertrag = { art: string; datum: string; partner: string; verguetung: string };

export type AngabenFormular = { year: number; gruendung: string; einlagekonto: string; rechte: string; personen: Person[]; vertraege: Vertrag[] };

/** Höchstzahl der Anteilseigner und der Verträge wie im Schema des Servers */
export const HOECHSTZAHL = 20;

/** Größter Betrag in Cent wie im Schema des Servers */
const HOECHSTBETRAG: Cents = 100_000_000_000_00;

/**
 * Fehler eines Betragsfelds mit dem Namen über ihm (`feld`); mit `pflicht` fehlt ein leeres, sonst gilt leer als 0.
 * `mehrzahl` für Namen wie „Lizenzen …“.
 */
export function betragFehler(
  text: string,
  feld: string,
  { pflicht = false, min = 0, mehrzahl = false }: { pflicht?: boolean; min?: Cents; mehrzahl?: boolean } = {},
): string | null {
  const verb = (einzahl: string, plural: string) => (mehrzahl ? plural : einzahl);
  if (text.trim() === "") return pflicht ? `${feld} ${verb("fehlt", "fehlen")}.` : null;
  const cents = parseEuro(text);
  if (cents === null) return `${feld} ${verb("ist", "sind")} kein gültiger Betrag.`;
  if (cents < min || cents > HOECHSTBETRAG)
    return `${feld} ${verb("muss", "müssen")} zwischen ${formatDecimal(min)} und ${formatDecimal(HOECHSTBETRAG)} liegen.`;
  return null;
}

const pflicht = (text: string, meldung: string) => (text.trim() === "" ? meldung : null);

/** Identifikationsnummer (11 Ziffern) oder Steuernummer im ELSTER-Format (13 Ziffern); Trennzeichen zählen nicht */
const nummerGueltig = (nummer: string) => [11, 13].includes(nummer.replace(/\D/g, "").length);

function anteilseignerFehler(p: Person): Record<string, string | null> {
  return {
    name: pflicht(p.name, "Name fehlt."),
    strasse: pflicht(p.strasse, "Straße und Hausnummer fehlen."),
    plzOrt: pflicht(p.plzOrt, "PLZ und Ort fehlen."),
    nummer:
      pflicht(p.nummer, "Identifikationsnummer oder Steuernummer fehlt.") ??
      (nummerGueltig(p.nummer) ? null : "Identifikationsnummer oder Steuernummer muss 11 oder 13 Ziffern haben."),
    beteiligung: betragFehler(p.beteiligung, "Beteiligung in Euro", { pflicht: true }),
    // Die Form (über 0 bis 100, zwei Nachkommastellen) steht im Hinweis am Feld
    anteil: pflicht(p.anteil, "Anteil in Prozent fehlt.") ?? (parseAnteil(p.anteil) === null ? "Anteil in Prozent ist ungültig." : null),
    religionsschluessel:
      p.kirchensteuer === 0
        ? null
        : (pflicht(p.religionsschluessel, "Religionsschlüssel fehlt.") ??
          (/^\d{6}$/.test(p.religionsschluessel.trim()) ? null : "Religionsschlüssel muss 6 Ziffern haben.")),
  };
}

function vertragFehler(v: Vertrag): Record<string, string | null> {
  return {
    art: pflicht(v.art, "Vertragsart fehlt."),
    datum: v.datum === "" ? "Abschluss oder letzte Änderung fehlt." : null,
    partner: pflicht(v.partner, "Vertragspartner fehlt."),
    verguetung: betragFehler(v.verguetung, "Vergütung im Jahr", { pflicht: true }),
  };
}

/** Schlüssel je Zeile: `anteilseigner.0.anteil`, `vertrag.1.verguetung` */
const zeilen = <T>(gruppe: string, liste: readonly T[], fehler: (zeile: T) => Record<string, string | null>) =>
  liste.flatMap((zeile, i) => Object.entries(fehler(zeile)).map(([feld, e]) => [`${gruppe}.${i}.${feld}`, e] as const));

/** Fehler der Angaben je Feld und Zeile, oder null, wo die Angabe stimmt */
export function kapgAngabenFehler(f: AngabenFormular): FieldErrors<string> {
  return {
    gruendung: f.gruendung === "" ? null : datumFehler(f.gruendung, `${f.year}-01-01`, `${f.year}-12-31`, "Gegründet am"),
    einlagekonto: betragFehler(f.einlagekonto, `Steuerliches Einlagekonto zum 31.12.${f.year - 1}`, { min: -HOECHSTBETRAG }),
    rechte: betragFehler(f.rechte, "Lizenzen an beschränkt Steuerpflichtige", { mehrzahl: true }),
    ...Object.fromEntries(zeilen("anteilseigner", f.personen, anteilseignerFehler)),
    ...Object.fromEntries(zeilen("vertrag", f.vertraege, vertragFehler)),
  };
}
