import { germanDay } from "@haben/core";

/**
 * Begrüßung auf der Übersicht: Gruß nach Tageszeit mit Vornamen, darunter ein ermutigender Satz. Bewusst ohne Zahlen,
 * Fristen und Mahnungen; was ansteht, steht darunter unter „Zu erledigen“. Gerechnet in deutscher Zeit wie
 * `lib/format.ts`, damit Server und Browser denselben Text zeigen.
 */

const stundeFormat = new Intl.DateTimeFormat("de-DE", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Berlin" });

/** Allgemeine Sätze, je Tag einer, damit der Text nicht bei jedem Aufruf der Seite wechselt */
export const SAETZE = [
  "Schön, dass du da bist. Bereit für deine Buchhaltung?",
  "Ordnung schaffen fühlt sich gut an.",
  "Jeder Beleg zählt, und du hast sie im Griff.",
  "Heute ist ein guter Tag für saubere Zahlen.",
  "Kleine Schritte, klarer Überblick.",
  "Du machst das selbst, und das ist stark.",
  "Schön, dich zu sehen. Los geht’s!",
  "Mit dir bleibt alles im Lot.",
  "Beleg für Beleg zum Ziel.",
  "Ein bisschen Ordnung, viel Ruhe im Kopf.",
  "Deine Zahlen freuen sich auf dich.",
  "Heute schon an dich gedacht? Dein Finanzamt-Ich dankt dir.",
  "Kaffee bereit? Dann los.",
] as const;

/** Von 23 bis 5 Uhr, je Tag einer */
export const NACHT_SAETZE = ["Nachtschicht? Die Zahlen leisten dir Gesellschaft.", "Die Welt schläft, deine Buchhaltung nicht."] as const;

/** Samstag und Sonntag, je Tag einer */
export const WOCHENENDE_SAETZE = [
  "Auch am Wochenende fleißig? Respekt.",
  "Kurz Ordnung machen, dann ab ins Wochenende.",
  "Wochenende, keine Eile. Deine Zahlen warten geduldig.",
  "Ein paar Minuten jetzt, ein entspannter Montag später.",
] as const;

function stunde(jetzt: Date): number {
  return Number(stundeFormat.formatToParts(jetzt).find((teil) => teil.type === "hour")?.value);
}

function nachts(jetzt: Date): boolean {
  const h = stunde(jetzt);
  return h >= 23 || h < 5;
}

/**
 * Erster Vorname aus dem Namen des Kontos; Titel wie „Dr.“ fallen weg. Bei „Nachname, Vorname“ (Anzeigename aus dem
 * Verzeichnis beim SSO) zählt der Teil nach dem Komma. Kein Name, oder nur eine E-Mail-Adresse: null
 */
export function vorname(name: string): string | null {
  const komma = name.indexOf(",");
  const wort = (komma === -1 ? name : name.slice(komma + 1))
    .trim()
    .split(/\s+/)
    .find((teil) => teil !== "" && !teil.endsWith("."));
  if (!wort || wort.includes("@")) return null;
  return wort;
}

/** „Guten Morgen, Erika“, nachts „Hallo, Nachteule Erika“; ohne Vornamen nur der Gruß */
export function gruss(name: string, jetzt = new Date()): string {
  const vor = vorname(name);
  if (nachts(jetzt)) return vor ? `Hallo, Nachteule ${vor}` : "Hallo, Nachteule";
  const h = stunde(jetzt);
  const anrede = h < 11 ? "Guten Morgen" : h < 18 ? "Hallo" : "Guten Abend";
  return vor ? `${anrede}, ${vor}` : anrede;
}

function proTag<T>(saetze: readonly T[], tag: string): T {
  return saetze[Math.floor(Date.parse(tag) / 86_400_000) % saetze.length] as T;
}

/**
 * Der Satz unter dem Gruß: ein Anlass, wenn einer passt (alles erledigt, nachts, Jahreswechsel, Monatsanfang, Wochentag),
 * sonst einer der allgemeinen Sätze, je Kalendertag fest.
 */
export function ermutigung(jetzt = new Date(), allesErledigt = false): string {
  if (allesErledigt) return "Alles erledigt. Genieß den Moment!";
  const tag = germanDay(jetzt);
  if (nachts(jetzt)) return proTag(NACHT_SAETZE, tag);
  const [jahr, monat, tagImMonat] = tag.split("-").map(Number) as [number, number, number];
  if (monat === 1 && tagImMonat <= 7) return "Neues Jahr, neuer Schwung. Schön, dass du da bist.";
  if (monat === 12 && tagImMonat >= 15) return "Das Jahr ist fast geschafft. Gut gemacht!";
  if (tagImMonat <= 3) return "Neuer Monat, frischer Start.";
  const wochentag = new Date(Date.UTC(jahr, monat - 1, tagImMonat)).getUTCDay();
  if (wochentag === 0 || wochentag === 6) return proTag(WOCHENENDE_SAETZE, tag);
  if (wochentag === 1) return "Guter Start in die Woche!";
  if (wochentag === 5) return "Fast Wochenende. Schön, dass du noch vorbeischaust.";
  return proTag(SAETZE, tag);
}
