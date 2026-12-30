/**
 * Überfällige Rechnungen und nächste Frist je Instanz für das Firmenportal (#4220): aus `haben status --json` (Feld
 * `anstehend`) in eine Datei neben dem Firmenportal, die es selbst neu liest. Nur, wenn PORTAL_ANSTEHEND_FILE in dessen .env
 * steht. Was fehlt, nicht passt oder sich nicht schreiben lässt, heißt „keine Angaben“, nie ein Abbruch: Firmen, Farben und
 * Logos gleicht portal trotzdem ab.
 */
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface Anstehend {
  /** ISO 8601 mit Zeitzone, wie die Instanz ihn meldet */
  stand: string;
  ueberfaelligeRechnungen: number;
  naechsteFrist: { name: string; tag: string } | null;
}

/** So heißt die Datei im Container (compose.yml bindet ./anstehend dorthin ein); eine andere schreibt der Betreiber selbst */
const IM_CONTAINER = "/anstehend/firmen.json";
const datei = (portalDir: string) => join(portalDir, "anstehend", "firmen.json");

type Objekt = Record<string, unknown>;
const objekt = (wert: unknown): Objekt | null => (typeof wert === "object" && wert !== null && !Array.isArray(wert) ? (wert as Objekt) : null);

/** Ein Kalendertag, den es gibt: Der 30. Februar käme als 2. März zurück */
const istTag = (wert: string) => /^\d{4}-\d{2}-\d{2}$/.test(wert) && new Date(`${wert}T00:00:00Z`).toJSON()?.slice(0, 10) === wert;
/** Höchstens 40 Zeichen: Mit endlosen Nachkommastellen machte eine einzelne Instanz die Datei für alle beliebig groß */
const istZeit = (wert: string) =>
  wert.length <= 40 &&
  /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(wert) &&
  istTag(wert.slice(0, 10)) &&
  !Number.isNaN(Date.parse(wert));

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
type Ziel = "aus" | "an" | "fremd";
export function anstehendZiel(wert: string | undefined): Ziel {
  return !wert ? "aus" : wert === IM_CONTAINER ? "an" : "fremd";
}

/** Je Adresse die Angaben vom letzten Lauf, für Instanzen, die gerade nicht antworten */
export async function bisherAnstehend(portalDir: string, ziel: Ziel): Promise<Map<string, Anstehend>> {
  const text = ziel === "an" ? await readFile(datei(portalDir), "utf8").catch(() => "") : "";
  return new Map(
    Object.entries(jsonObjekt(text)).flatMap(([url, wert]) => {
      const angabe = angabeAus(wert);
      return angabe ? [[url, angabe] as const] : [];
    }),
  );
}

interface Firma {
  instanz: { name: string };
  url: string;
  anstehend: Anstehend | null;
}

/** Für den Container lesbar (USER bun), auch bei umask 027 oder 077; der Grund, wenn es nicht geht */
async function schreiben(portalDir: string, firmen: readonly Firma[]): Promise<string | null> {
  const ziel = datei(portalDir);
  const neu = `${ziel}.portal-neu`;
  const angaben = Object.fromEntries(firmen.flatMap((f) => (f.anstehend ? [[f.url, f.anstehend]] : [])));
  try {
    await mkdir(join(portalDir, "anstehend"), { recursive: true });
    await chmod(join(portalDir, "anstehend"), 0o755);
    await writeFile(neu, `${JSON.stringify(angaben, null, 2)}\n`);
    await chmod(neu, 0o644);
    await rename(neu, ziel);
    return null;
  } catch (error) {
    await rm(neu, { force: true }).catch(() => {});
    return (error as { code?: string }).code ?? "Fehler";
  }
}

/**
 * Schreibt die Datei und nennt, was portal dazu ausgibt: nur Namen der Instanzen, nie die Angaben. Eigens und nicht mit der .env
 * und den Logos, weil deren Abgleich nicht daran hängen soll; ohne Neustart, das Firmenportal liest die Datei selbst neu.
 */
export async function anstehendAblegen(portalDir: string, ziel: Ziel, firmen: readonly Firma[]): Promise<{ zeilen: string[]; warnung?: string }> {
  if (ziel === "aus") return { zeilen: [] };
  if (ziel === "fremd") return { zeilen: [`Rechnungen und Fristen nicht geschrieben: PORTAL_ANSTEHEND_FILE nennt nicht ${IM_CONTAINER}.`] };
  const grund = await schreiben(portalDir, firmen);
  // Docker legt das Verzeichnis als root an, wenn das Firmenportal vor dem ersten portal damit startet
  if (grund)
    return {
      zeilen: [],
      warnung: `Warnung: ${datei(portalDir)} nicht geschrieben (${grund}). Gehört sie dir nicht, lösche das Verzeichnis anstehend/ und rufe portal noch einmal auf.`,
    };
  const namen = (mit: boolean) =>
    firmen
      .filter((f) => (f.anstehend !== null) === mit)
      .map((f) => f.instanz.name)
      .join(" ");
  return {
    zeilen: [
      ...(namen(true) ? [`Rechnungen und Fristen geschrieben: ${namen(true)}`] : []),
      ...(namen(false)
        ? [
            `Ohne Angaben zu Rechnungen und Fristen (nicht erreicht, älteres Haben, noch keine Firma oder ein Fehler, den haben status --json dort nennt): ${namen(false)}`,
          ]
        : []),
    ],
  };
}
