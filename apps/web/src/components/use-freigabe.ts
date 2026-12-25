import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import {
  abschlussText,
  aufteilen,
  ergebnisText,
  type Freigabe,
  FREIGEBEN_JE_AUFRUF,
  type LaufDaten,
  ohneMailGruppen,
  PRUEFEN_JE_AUFRUF,
  type Pruefung,
  pruefText,
} from "../lib/freigabe.ts";
import { errorMessage } from "../lib/format.ts";
import type { Notice } from "../lib/use-action.ts";
import { checkFreigabe, resendFreigabe, runFreigabe } from "../server/functions/entwuerfe-freigeben.ts";
import { inPaketen } from "./in-paketen.ts";

/** Was gerade läuft und wie weit */
export type Fortschritt = { text: string; fertig: number; gesamt: number; haeltAn: boolean };

/**
 * Schickt Einträge in Paketen nacheinander an den Server und zeigt, wie weit es ist. „Anhalten“ und das Verlassen der Seite
 * wirken nach dem laufenden Paket.
 */
function useArbeit() {
  const [fortschritt, setFortschritt] = useState<Fortschritt | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const angehalten = useRef(false);
  useEffect(() => {
    angehalten.current = false;
    return () => {
      angehalten.current = true;
    };
  }, []);

  /** Schickt alle Einträge in Paketen; bei einem Fehler oder Anhalten kommt zurück, was bis dahin fertig ist */
  async function arbeite<E, T>(text: string, eintraege: readonly E[], aufruf: (teil: E[]) => Promise<T[]>, groesse: number) {
    angehalten.current = false;
    setNotice(null);
    setFortschritt({ text, fertig: 0, gesamt: eintraege.length, haeltAn: false });
    const fertig: T[] = [];
    try {
      await inPaketen(eintraege, aufruf, groesse, (teil) => {
        fertig.push(...teil);
        setFortschritt({ text, fertig: fertig.length, gesamt: eintraege.length, haeltAn: angehalten.current });
        return !angehalten.current;
      });
      return { fertig, fehler: null, vollstaendig: fertig.length === eintraege.length };
    } catch (error) {
      return { fertig, fehler: errorMessage(error), vollstaendig: false };
    } finally {
      setFortschritt(null);
    }
  }

  /** Bekommt den Fokus: Die Karte mit dem Fortschritt hatte ihn und ist weg */
  const melden = (text: string, gelungen: boolean) => setNotice({ tone: gelungen ? "ok" : "danger", text, fokus: true });

  const anhalten = () => {
    angehalten.current = true;
    setFortschritt((stand) => stand && { ...stand, haeltAn: true });
  };
  return { fortschritt, notice, arbeite, melden, anhalten };
}

/** Warum eine E-Mail nicht ging, je Rechnung */
const versandFehler = (ergebnis: readonly Freigabe[]) =>
  new Map(
    ergebnis.flatMap((e) => {
      const grund = e.versand?.status === "fehlgeschlagen" ? e.versand.fehler : null;
      return grund ? [[e.id, grund] as const] : [];
    }),
  );

/**
 * Zustand eines Laufs (#2638): prüfen, auswählen, festschreiben und E-Mails nachholen. Was festgeschrieben ist, bleibt es
 * auch nach dem Anhalten.
 */
export function useFreigabe(lauf: LaufDaten, mailBereit: boolean) {
  const router = useRouter();
  const pruefen = useServerFn(checkFreigabe);
  const freigeben = useServerFn(runFreigabe);
  const nachholen = useServerFn(resendFreigabe);
  const { fortschritt, notice, arbeite, melden, anhalten } = useArbeit();
  const [pruefung, setPruefung] = useState<Pruefung[] | null>(null);
  const [abgewaehlt, setAbgewaehlt] = useState<ReadonlySet<string>>(new Set());
  const [senden, setSenden] = useState(mailBereit);
  const [ergebnis, setErgebnis] = useState<(Freigabe & { kunde: string; kennung: string })[] | null>(null);
  const [mailFehler, setMailFehler] = useState<ReadonlyMap<string, string>>(new Map());

  const { quelle, datum } = lauf;
  const { waehlbar, ausgeschlossen } = aufteilen(lauf.entwuerfe, pruefung ?? [], senden);
  const auswahl = waehlbar.filter((e) => !abgewaehlt.has(e.id));

  async function onPruefen() {
    setPruefung(null);
    setErgebnis(null);
    setAbgewaehlt(new Set());
    const ids = lauf.entwuerfe.map((e) => e.id);
    const { fertig, fehler, vollstaendig } = await arbeite(
      "Entwürfe prüfen",
      ids,
      (teil) => pruefen({ data: { quelle, datum, ids: teil } }),
      PRUEFEN_JE_AUFRUF,
    );
    // Erst nach dem Prüfen: Die gezeigten Beträge sind so nie älter als der geprüfte Stand, eine spätere Änderung lehnt der Server ab
    await router.invalidate();
    if (fertig.length > 0) setPruefung(fertig);
    if (fehler) melden(fehler, false);
    else melden(abschlussText(pruefText(aufteilen(lauf.entwuerfe, fertig, senden)), { fehler, vollstaendig }), true);
  }

  async function onFreigeben() {
    const namen = new Map(auswahl.map((e) => [e.id, e]));
    const entwuerfe = auswahl.map(({ id, version }) => ({ id, version }));
    const text = senden ? "Festschreiben und senden" : "Festschreiben";
    const { fertig, ...ende } = await arbeite(text, entwuerfe, (teil) => freigeben({ data: { quelle, datum, senden, entwuerfe: teil } }), FREIGEBEN_JE_AUFRUF);
    setPruefung(null);
    setErgebnis(fertig.map((e) => ({ ...e, kunde: namen.get(e.id)?.kunde ?? "", kennung: namen.get(e.id)?.kennung ?? "" })));
    setMailFehler(versandFehler(fertig));
    const gelungen = !ende.fehler && fertig.every((e) => e.fehler === null && e.versand?.status !== "fehlgeschlagen");
    melden(abschlussText(ergebnisText(fertig), ende), gelungen);
    await router.invalidate();
  }

  async function onNachholen(ids: string[]) {
    const { fertig, ...ende } = await arbeite("E-Mails senden", ids, (teil) => nachholen({ data: { quelle, datum, ids: teil } }), FREIGEBEN_JE_AUFRUF);
    const gesendet = fertig.filter((e) => e.versand && e.versand.status !== "fehlgeschlagen").length;
    setMailFehler((vorher) => new Map([...vorher, ...versandFehler(fertig)]));
    melden(abschlussText(`${gesendet} von ${ids.length} per E-Mail gesendet.`, ende), !ende.fehler && gesendet === fertig.length);
    await router.invalidate();
  }

  const umschalten = (id: string) =>
    setAbgewaehlt((vorher) => {
      const neu = new Set(vorher);
      if (!neu.delete(id)) neu.add(id);
      return neu;
    });
  const alle = () => setAbgewaehlt(auswahl.length === waehlbar.length ? new Set(waehlbar.map((e) => e.id)) : new Set());

  return {
    geprueft: pruefung !== null,
    waehlbar,
    ausgeschlossen,
    auswahl,
    umschalten,
    alle,
    senden,
    setSenden,
    fortschritt,
    anhalten,
    ergebnis,
    ohneMail: ohneMailGruppen(lauf.ohneMail, mailFehler),
    notice,
    onPruefen,
    onFreigeben,
    onNachholen,
  };
}
