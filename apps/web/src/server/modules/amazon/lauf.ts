import { reportInternalError, userClientError } from "../../errors.ts";
import { type AbrufFortschritt, type AbrufOptionen, amazonDatenabruf, type AmazonAbrufErgebnis } from "./abruf.ts";
import { deleteAmazonSpConnection, updateAmazonZeitplan } from "./connections.ts";
import { type AbrufMeldung, abrufMeldungen, istNichtsNeues } from "./meldungen.ts";

/*
 * Amazon Datenabruf im Hintergrund (#1947): Ein Abruf dauert bei Amazons Drosselung Minuten, länger als eine Anfrage
 * darf. Der Lauf startet ohne Warten auf das Ende; die Seite fragt seinen Stand ab. Höchstens ein Lauf je Prozess, der
 * Stand liegt nur im Speicher: Ein Neustart beendet den Lauf, das Protokoll sichert, dass der nächste dort weitermacht.
 * Die Meldungen am Ende bleiben bis „Meldungen schließen“ oder zum nächsten Start, damit jede Seite sie zeigt, auch wenn
 * niemand das Ende miterlebt hat (#2209).
 */

export interface AmazonLaufStand {
  laeuft: boolean;
  gestartet: string;
  phase: AbrufFortschritt["phase"] | "fertig";
  nummer: number;
  gesamt: number;
  wartenBis: string | null;
  zuletzt: string | null;
  abbrechenAngefragt: boolean;
  meldungen: AbrufMeldung[];
}

/** Ergebnis eines Laufs für den Scheduler; `fehler` nennt einen Abbruch, den die Seite als Meldung zeigt */
export interface AmazonLaufEnde {
  ergebnis: AmazonAbrufErgebnis | null;
  fehler: string | null;
}

/** Der Scheduler lässt „Keine neuen Abrechnungen“ weg, damit die Bankseite nicht täglich dieselbe Meldung zeigt */
export interface LaufSteuerung {
  meldungen?: "alle" | "wichtige";
}

let aktuell: { stand: AmazonLaufStand; abbruch: AbortController; ende: Promise<AmazonLaufEnde> } | null = null;

const kopie = (s: AmazonLaufStand): AmazonLaufStand => ({ ...s, meldungen: [...s.meldungen] });

/**
 * Jeder Lauf – von Hand oder vom Scheduler – ist eine Prüfung: Er schreibt den Stand für den nächsten Termin und die
 * Statuszeile. Ein Fehler beim Schreiben darf den Abruf nicht scheitern lassen; der nächste Lauf versucht es erneut.
 */
async function schreibeZeitplan(actor: string, gestartet: string, ergebnis: AmazonAbrufErgebnis | null, fehler: string | null): Promise<void> {
  const meldung = fehler ?? (ergebnis && ergebnis.fehler.length > 0 ? ergebnis.fehler.join("; ") : null);
  try {
    await updateAmazonZeitplan(actor, {
      lastCheckAt: new Date(gestartet),
      lastError: meldung ? meldung.slice(0, 500) : null,
      // Nur das Zeitlimit wird beim nächsten stündlichen Lauf fortgesetzt. Ein Abbruch von Hand soll nicht von selbst
      // weiterlaufen, und ein Zugangsfehler wird nach etwa einem Tag erneut versucht.
      unvollstaendig: ergebnis?.abbruch === "zeitlimit",
    });
  } catch (error) {
    console.error("Amazon-Zeitplan konnte nicht geschrieben werden", error);
  }
}

export function amazonLaufStarten(actor: string, optionen: Omit<AbrufOptionen, "fortschritt" | "signal"> = {}, steuerung: LaufSteuerung = {}): AmazonLaufStand {
  if (aktuell?.stand.laeuft) return kopie(aktuell.stand);
  const abbruch = new AbortController();
  const stand: AmazonLaufStand = {
    laeuft: true,
    gestartet: new Date().toISOString(),
    phase: "liste",
    nummer: 0,
    gesamt: 0,
    wartenBis: null,
    zuletzt: null,
    abbrechenAngefragt: false,
    meldungen: [],
  };
  const ende = amazonDatenabruf(actor, {
    ...optionen,
    signal: abbruch.signal,
    fortschritt: (f) => {
      stand.phase = f.phase;
      if (f.phase === "laden") Object.assign(stand, { nummer: f.nummer, gesamt: f.gesamt, zuletzt: f.zuletzt, wartenBis: null });
      if (f.phase === "warten") Object.assign(stand, { nummer: f.nummer, gesamt: f.gesamt, wartenBis: new Date(f.bis).toISOString() });
    },
  })
    .then(async (ergebnis) => {
      stand.meldungen = steuerung.meldungen === "wichtige" && istNichtsNeues(ergebnis) ? [] : abrufMeldungen(ergebnis);
      await schreibeZeitplan(actor, stand.gestartet, ergebnis, null);
      return { ergebnis, fehler: null };
    })
    .catch(async (error: unknown) => {
      const fehler = userClientError(error)?.message ?? reportInternalError("Amazon Datenabruf im Hintergrund", error);
      stand.meldungen = [{ tone: "danger", text: fehler }];
      await schreibeZeitplan(actor, stand.gestartet, null, fehler);
      return { ergebnis: null, fehler };
    })
    .finally(() => {
      Object.assign(stand, { laeuft: false, phase: "fertig", wartenBis: null });
    });
  aktuell = { stand, abbruch, ende };
  return kopie(stand);
}

/**
 * Startet denselben Lauf wie der Knopf und wartet auf sein Ergebnis (Scheduler, #2562). Läuft schon einer, etwa von
 * Hand gestartet, wird dieser abgewartet; ein zweiter Download derselben Reports entsteht nicht.
 */
export async function amazonLaufAusfuehren(
  actor: string,
  optionen: Omit<AbrufOptionen, "fortschritt" | "signal"> = {},
  steuerung: LaufSteuerung = {},
): Promise<AmazonLaufEnde> {
  amazonLaufStarten(actor, optionen, steuerung);
  if (!aktuell) return { ergebnis: null, fehler: "Der Amazon-Abruf konnte nicht gestartet werden." };
  return await aktuell.ende;
}

export function amazonLaufStand(): AmazonLaufStand | null {
  return aktuell ? kopie(aktuell.stand) : null;
}

export function amazonLaufAbbrechen(): void {
  if (!aktuell?.stand.laeuft) return;
  aktuell.stand.abbrechenAngefragt = true;
  aktuell.abbruch.abort();
}

/** „Meldungen schließen“ für den Lauf, der `gestartet` begann; die eines neueren Laufs bleiben stehen */
export function amazonLaufMeldungenSchliessen(gestartet: string): void {
  if (aktuell && !aktuell.stand.laeuft && aktuell.stand.gestartet === gestartet) aktuell.stand.meldungen = [];
}

/** Zugang entfernen: ein laufender Abruf endet nach dem aktuellen Report, statt mit dem gelöschten Zugang weiterzuladen */
export async function amazonZugangEntfernen(actor: string): Promise<void> {
  amazonLaufAbbrechen();
  await deleteAmazonSpConnection(actor);
}

/** Für Tests: wartet, bis der aktuelle Lauf zu Ende ist */
export async function amazonLaufBeendet(): Promise<void> {
  await aktuell?.ende;
}
