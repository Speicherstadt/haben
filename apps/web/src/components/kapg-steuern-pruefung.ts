import { HOECHSTER_HEBESATZ, mindestHebesatz, parseWholePercent } from "@haben/core";
import type { FieldErrors } from "../lib/use-submit-check.ts";
import { betragFehler } from "./kapg-angaben-pruefung.ts";

/*
 * Prüfung der Angaben zur Körperschaft- und Gewerbesteuer (KapgSteuern.tsx, #1277): je Feld eine Meldung, mit den Grenzen
 * von kapgAngabenSchema und dem Mindesthebesatz aus saveKapgAngaben (server/modules/koerperschaft/koerperschaft.ts).
 */

export type SteuernFeld = "hebesatz" | "vortragKst" | "vortragGewst" | "ruecktrag";

export type SteuernFormular = { year: number } & Record<SteuernFeld, string>;

function hebesatzFehler(text: string, year: number): string | null {
  if (text.trim() === "") return "Hebesatz der Gemeinde fehlt.";
  const satz = parseWholePercent(text);
  if (satz === null) return "Hebesatz der Gemeinde muss eine ganze Zahl sein.";
  const mindest = mindestHebesatz(year);
  if (satz < mindest) return `Hebesatz der Gemeinde muss ${year} mindestens ${mindest} % sein.`;
  return satz > HOECHSTER_HEBESATZ ? `Hebesatz der Gemeinde darf höchstens ${HOECHSTER_HEBESATZ.toLocaleString("de-DE")} % sein.` : null;
}

/** Fehler der Angaben je Feld, oder null, wo die Angabe stimmt; leere Verlustvorträge gelten als 0 */
export function kapgSteuernFehler(f: SteuernFormular): FieldErrors<SteuernFeld> {
  return {
    hebesatz: hebesatzFehler(f.hebesatz, f.year),
    vortragKst: betragFehler(f.vortragKst, `Verlustvortrag Körperschaftsteuer zum 31.12.${f.year - 1}`),
    vortragGewst: betragFehler(f.vortragGewst, `Gewerbeverlust zum 31.12.${f.year - 1}`),
    ruecktrag: betragFehler(f.ruecktrag, "Verlustrücktrag in die Vorjahre"),
  };
}
