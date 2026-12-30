/**
 * Überfällige Rechnungen und nächste Frist je Instanz für das Firmenportal (#4220): aus `haben status --json` (Feld
 * `anstehend`) in eine Datei neben dem Firmenportal, die es selbst neu liest. Nur, wenn PORTAL_ANSTEHEND_FILE in dessen .env
 * steht. Was fehlt oder nicht passt, heißt „keine Angaben“, nie ein Abbruch.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export interface Anstehend {
  /** ISO 8601 mit Zeitzone, wie die Instanz ihn meldet */
  stand: string;
  ueberfaelligeRechnungen: number;
  naechsteFrist: { name: string; tag: string } | null;
}

/** So heißt die Datei im Container (compose.yml bindet ./anstehend dorthin ein); eine andere schreibt der Betreiber selbst */
const IM_CONTAINER = "/anstehend/firmen.json";
export const ANSTEHEND_ORDNER = "anstehend";
export const anstehendDatei = (portalDir: string) => join(portalDir, ANSTEHEND_ORDNER, "firmen.json");

type Objekt = Record<string, unknown>;
const objekt = (wert: unknown): Objekt | null => (typeof wert === "object" && wert !== null && !Array.isArray(wert) ? (wert as Objekt) : null);

/** Ein Kalendertag, den es gibt: Der 30. Februar käme als 2. März zurück */
const istTag = (wert: string) => /^\d{4}-\d{2}-\d{2}$/.test(wert) && new Date(`${wert}T00:00:00Z`).toJSON()?.slice(0, 10) === wert;
const istZeit = (wert: string) =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(wert) && istTag(wert.slice(0, 10)) && !Number.isNaN(Date.parse(wert));

function fristAus(wert: unknown): Anstehend["naechsteFrist"] | undefined {
  if (wert === null) return null;
  const { name, tag } = objekt(wert) ?? {};
  if (typeof name !== "string" || !/^[^\p{Cc}\p{Cf}]{1,120}$/u.test(name) || typeof tag !== "string" || !istTag(tag)) return undefined;
  return { name, tag };
}

/** Dieselben Regeln wie im Firmenportal (apps/firmenportal/src/anstehend.ts), portal-anstehend.test.ts gleicht beides ab */
function angabeAus(wert: unknown): Anstehend | null {
  const { stand, ueberfaelligeRechnungen, naechsteFrist } = objekt(wert) ?? {};
  const frist = fristAus(naechsteFrist);
  if (typeof stand !== "string" || !istZeit(stand) || frist === undefined) return null;
  if (typeof ueberfaelligeRechnungen !== "number" || !Number.isSafeInteger(ueberfaelligeRechnungen) || ueberfaelligeRechnungen < 0) return null;
  return { stand, ueberfaelligeRechnungen, naechsteFrist: frist };
}

function jsonObjekt(text: string): Objekt {
  try {
    return objekt(JSON.parse(text)) ?? {};
  } catch {
    return {};
  }
}

/** Die Angaben aus der Ausgabe von `haben status --json`; ohne Feld (älteres Image), ohne Firma oder bei kaputtem JSON keine */
export const anstehendAus = (stdout: string): Anstehend | null => angabeAus(jsonObjekt(stdout).anstehend);

/** Schreibt das Werkzeug die Datei? `fremd`: Das Firmenportal liest eine andere */
export function anstehendZiel(wert: string | undefined): "aus" | "an" | "fremd" {
  return !wert ? "aus" : wert === IM_CONTAINER ? "an" : "fremd";
}

/** Je Adresse die Angaben vom letzten Lauf, für Instanzen, die gerade nicht antworten */
export async function bisherAnstehend(portalDir: string): Promise<Map<string, Anstehend>> {
  const pfad = anstehendDatei(portalDir);
  const eintraege = existsSync(pfad) ? Object.entries(jsonObjekt(await readFile(pfad, "utf8"))) : [];
  return new Map(
    eintraege.flatMap(([url, wert]) => {
      const angabe = angabeAus(wert);
      return angabe ? [[url, angabe] as const] : [];
    }),
  );
}

interface Firma {
  url: string;
  anstehend: Anstehend | null;
}

export const anstehendText = (firmen: readonly Firma[]) =>
  `${JSON.stringify(Object.fromEntries(firmen.flatMap((f) => (f.anstehend ? [[f.url, f.anstehend]] : []))), null, 2)}\n`;

/** Was portal dazu ausgibt; nur Namen der Instanzen, nie die Angaben */
export function anstehendMeldungen(ziel: ReturnType<typeof anstehendZiel>, firmen: readonly (Firma & { instanz: { name: string } })[]): string[] {
  if (ziel === "aus") return [];
  if (ziel === "fremd") return [`Rechnungen und Fristen nicht geschrieben: PORTAL_ANSTEHEND_FILE nennt nicht ${IM_CONTAINER}.`];
  const namen = (mit: boolean) =>
    firmen
      .filter((f) => (f.anstehend !== null) === mit)
      .map((f) => f.instanz.name)
      .join(" ");
  return [
    ...(namen(true) ? [`Rechnungen und Fristen geschrieben: ${namen(true)}`] : []),
    ...(namen(false) ? [`Ohne Angaben zu Rechnungen und Fristen (nicht erreicht, älteres Haben oder noch keine Firma): ${namen(false)}`] : []),
  ];
}
