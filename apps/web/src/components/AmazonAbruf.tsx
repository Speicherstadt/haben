import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { ActionMenuItem } from "./MoreActionsMenu.tsx";
import type { ImportMessage } from "./BankImportMeldungen.tsx";
import { restMinuten } from "../lib/amazon-restzeit.ts";
import { errorMessage } from "../lib/format.ts";
import {
  amazonDatenabrufAbbrechenFn,
  amazonDatenabrufMeldungenSchliessenFn,
  amazonDatenabrufStandFn,
  amazonDatenabrufStartenFn,
} from "../server/functions/amazon.ts";

type Stand = NonNullable<Awaited<ReturnType<typeof amazonDatenabrufStandFn>>>;

const uhrzeit = (iso: string) => new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** Statuszeile eines laufenden Abrufs: die Phase für die Live-Region, „zuletzt“ daneben */
export function laufText(s: Stand, jetzt = Date.now()): { phase: string; zuletzt: string | null } {
  if (s.abbrechenAngefragt) return { phase: "Wird beendet …", zuletzt: null };
  if (s.phase === "liste") return { phase: "Fragt Amazon nach den Abrechnungen …", zuletzt: null };
  const nr = `Report ${s.nummer} von ${s.gesamt}`;
  if (s.phase === "warten" && s.wartenBis) {
    const min = restMinuten({ nummer: s.nummer, gesamt: s.gesamt, wartenBis: s.wartenBis }, jetzt);
    return {
      phase: `Amazon drosselt die Abrufe: ${s.gesamt === 0 ? "Liste der Abrechnungen" : nr}, nächster Versuch um ${uhrzeit(s.wartenBis)} Uhr · noch etwa ${min === 1 ? "1 Minute" : `${min} Minuten`}`,
      zuletzt: null,
    };
  }
  return { phase: `${nr} …`, zuletzt: s.zuletzt };
}

export type LaufText = ReturnType<typeof laufText>;

const NICHT_VERFUEGBAR =
  "Der Stand des Abrufs ist nicht mehr verfügbar, etwa nach einem Neustart des Servers. Erneut „Amazon Datenabruf“ macht dort weiter, wo er war.";
const NICHT_ABFRAGBAR = "Der Stand des Abrufs lässt sich nicht abfragen. Lade die Seite neu; erneut „Amazon Datenabruf“ macht dort weiter, wo er war.";

/** Fragt den Stand eines laufenden Abrufs alle 2 s ab, bis er endet (`amEnde`) oder sich nicht mehr abfragen lässt */
function useLaufVerfolgen({
  laeuft,
  abfragen,
  setStand,
  amEnde,
  onMessages,
}: {
  laeuft: boolean;
  abfragen: () => Promise<Stand | null>;
  setStand: (s: Stand | null) => void;
  amEnde: (s: Stand) => void;
  onMessages: (messages: ImportMessage[]) => void;
}) {
  useEffect(() => {
    if (!laeuft) return;
    let gestoppt = false;
    let timer: ReturnType<typeof setTimeout>;
    let fehlversuche = 0;
    const beenden = (message: ImportMessage) => {
      setStand(null);
      onMessages([message]);
    };
    const abfrage = async () => {
      let s: Stand | null | undefined;
      try {
        s = await abfragen();
        fehlversuche = 0;
      } catch {
        fehlversuche++;
      }
      if (gestoppt) return;
      if (s === undefined) {
        if (fehlversuche >= 3) return beenden({ tone: "danger", text: NICHT_ABFRAGBAR });
      } else if (!s) {
        return beenden({ tone: "info", text: NICHT_VERFUEGBAR });
      } else {
        setStand(s);
        if (!s.laeuft) return amEnde(s);
      }
      timer = setTimeout(() => void abfrage(), 2000);
    };
    timer = setTimeout(() => void abfrage(), 2000);
    return () => {
      gestoppt = true;
      clearTimeout(timer);
    };
  }, [laeuft, abfragen, setStand, amEnde, onMessages]);
}

/**
 * Stand beim Laden und, solange hier nichts läuft, alle 5 s: Ein Lauf an anderer Stelle (Abschnitt, Karte, andere Seite)
 * wird hier verfolgt; die Meldungen eines beendeten, die noch niemand geschlossen hat, erscheinen hier, auch wenn das Ende
 * niemand miterlebt hat (#2209)
 */
function useStandUebernehmen({
  aktiv,
  laeuft,
  abfragen,
  setStand,
  onMessages,
  gezeigt,
}: {
  aktiv: boolean;
  laeuft: boolean;
  abfragen: () => Promise<Stand | null>;
  setStand: (s: Stand | null) => void;
  onMessages: (messages: ImportMessage[]) => void;
  gezeigt: RefObject<string | null>;
}) {
  const uebernehmen = useCallback(
    (s: Stand | null) => {
      if (s?.laeuft) setStand(s);
      else if (s && s.meldungen.length > 0 && gezeigt.current !== s.gestartet) {
        gezeigt.current = s.gestartet;
        onMessages(s.meldungen);
      }
    },
    [setStand, onMessages, gezeigt],
  );

  useEffect(() => {
    if (!aktiv) return;
    void abfragen()
      .then(uebernehmen)
      .catch(() => {});
  }, [abfragen, aktiv, uebernehmen]);

  useEffect(() => {
    if (!aktiv || laeuft) return;
    const timer = setInterval(() => {
      void abfragen()
        .then(uebernehmen)
        .catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [aktiv, laeuft, abfragen, uebernehmen]);
}

/**
 * „Amazon Datenabruf“ (#1947): startet den Abruf im Hintergrund und hält seinen Fortschritt; der Stand wird alle 2 s
 * abgefragt, auch nach Neuladen der Seite. Der Abschnitt Amazon-Abrechnungen, die Zeilen unter Verbindungen und das ⋯ der
 * Amazon-Karte auf der Bankseite nutzen denselben Aufruf; die Meldungen am Ende gehen an `onMessages`, auch nach dem
 * Neuladen, bis die Seite `meldungenSchliessen` ruft (#2209).
 *
 * `aktiv` schaltet die Abfragen ab, solange es keinen Amazon-Zugang und kein Amazon-Konto gibt: Ohne Amazon soll keine
 * offene Bankseite alle 5 s beim Server nachfragen.
 */
export function useAmazonAbruf(onMessages: (messages: ImportMessage[]) => void, aktiv = true) {
  const router = useRouter();
  const starten = useServerFn(amazonDatenabrufStartenFn);
  const abfragen = useServerFn(amazonDatenabrufStandFn);
  const abbrechen = useServerFn(amazonDatenabrufAbbrechenFn);
  const schliessen = useServerFn(amazonDatenabrufMeldungenSchliessenFn);
  const [stand, setStand] = useState<Stand | null>(null);
  /** Wo gestartet wurde: Abschnitt unten oder Seite oben (Zeile, Karte); dort steht dann der Fortschritt. Null nach dem Neuladen: oben */
  const [quelle, setQuelle] = useState<"abschnitt" | "seite" | null>(null);
  const laeuft = stand?.laeuft ?? false;
  /** Beginn des Laufs, dessen Meldungen diese Seite schon zeigt: jede Meldung einmal je Seite (#2209) */
  const gezeigt = useRef<string | null>(null);
  useStandUebernehmen({ aktiv, laeuft, abfragen, setStand, onMessages, gezeigt });

  // Am Ende eines hier verfolgten Laufs: Meldungen zeigen und die Daten der Seite neu laden
  const amEnde = useCallback(
    (s: Stand) => {
      gezeigt.current = s.gestartet;
      onMessages(s.meldungen);
      void router.invalidate();
    },
    [onMessages, router],
  );
  useLaufVerfolgen({ laeuft, abfragen, setStand, amEnde, onMessages });

  const start = useCallback(
    async (wo: "abschnitt" | "seite") => {
      setQuelle(wo);
      onMessages([]);
      try {
        setStand(await starten());
      } catch (error) {
        onMessages([{ tone: "danger", text: errorMessage(error) }]);
      }
    },
    [starten, onMessages],
  );

  const abbrechenJetzt = useCallback(async () => {
    try {
      const s = await abbrechen();
      if (s) setStand(s);
    } catch (error) {
      onMessages([{ tone: "danger", text: errorMessage(error) }]);
    }
  }, [abbrechen, onMessages]);

  /** „Meldungen schließen“ auf der Seite: auch der Server vergisst sie, damit sie nach dem Neuladen nicht wiederkommen */
  const meldungenSchliessen = useCallback(() => {
    if (gezeigt.current) void schliessen({ data: { gestartet: gezeigt.current } }).catch(() => {});
  }, [schliessen]);

  return {
    laeuft,
    stand,
    quelle,
    abbrechenAngefragt: stand?.abbrechenAngefragt ?? false,
    start,
    abbrechen: abbrechenJetzt,
    meldungenSchliessen,
  };
}

export type AmazonAbruf = ReturnType<typeof useAmazonAbruf>;

/** Knopf und Abbrechen; der Aufrufer entscheidet, wo der Fortschritt steht */
export function AmazonDatenabrufKnopf({
  abruf,
  disabled = false,
  quelle = "abschnitt",
}: {
  abruf: AmazonAbruf;
  disabled?: boolean;
  quelle?: "abschnitt" | "seite";
}) {
  return (
    <>
      <button type="button" className="btn" disabled={disabled || abruf.laeuft} onClick={() => void abruf.start(quelle)}>
        {abruf.laeuft ? "Amazon Datenabruf läuft …" : "Amazon Datenabruf"}
      </button>
      {abruf.laeuft && (
        <button type="button" className="btn" disabled={abruf.abbrechenAngefragt} onClick={() => void abruf.abbrechen()}>
          Abbrechen
        </button>
      )}
    </>
  );
}

/** Menüpunkt „Amazon Datenabruf“ für Zeile und Karte; während des Laufs gesperrt und mit „läuft …“ (#1947) */
export function amazonMenuePunkt(amazon: { starten: (wo: "abschnitt" | "seite") => void; laeuft: boolean }): ActionMenuItem {
  return {
    key: "amazon",
    label: amazon.laeuft ? "Amazon Datenabruf läuft …" : "Amazon Datenabruf",
    disabled: amazon.laeuft,
    onSelect: () => amazon.starten("seite"),
  };
}

/**
 * Fortschritt des Abrufs: die Phase für die Live-Region, „zuletzt“ darunter; null, solange nichts läuft.
 * `mitAbbrechen` setzt den Knopf daneben — dort, wo es sonst kein Abbrechen gibt (Karte auf der Bankseite).
 */
export function AmazonAbrufStatus({
  abruf,
  ausrichtung,
  mitAbbrechen = false,
}: {
  abruf: AmazonAbruf;
  ausrichtung?: "left" | "right";
  mitAbbrechen?: boolean;
}): ReactNode {
  if (!abruf.laeuft || !abruf.stand) return null;
  const text = laufText(abruf.stand);
  const seite = ausrichtung ?? "left";
  return (
    <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: seite === "right" ? "flex-end" : "flex-start", flexWrap: "wrap" }}>
      <div>
        <p className="small muted" role="status" style={{ margin: 0, textAlign: seite }}>
          {text.phase}
        </p>
        {text.zuletzt && (
          <p className="small muted" style={{ margin: 0, textAlign: seite }}>
            zuletzt: {text.zuletzt}
          </p>
        )}
      </div>
      {mitAbbrechen && (
        <button type="button" className="btn btn-sm" disabled={abruf.abbrechenAngefragt} onClick={() => void abruf.abbrechen()}>
          Abbrechen
        </button>
      )}
    </div>
  );
}
