import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { abschlussText, aufteilen, type LaufDaten, ohneMailGruppen, PRUEFEN_JE_AUFRUF, type Pruefung, pruefText } from "../lib/freigabe.ts";
import { alleUmschalten, arbeiteInPaketen, type Ende, freigeben, nachsenden, neuLaden, type Steuerung } from "../lib/freigabe-ablauf.ts";
import type { Notice } from "../lib/use-action.ts";
import { checkFreigabe, getFreigabe, resendFreigabe, runFreigabe } from "../server/functions/entwuerfe-freigeben.ts";

/** Was gerade läuft und wie weit */
export type Fortschritt = { text: string; fertig: number; gesamt: number; haeltAn: boolean };

/**
 * Zeigt, wie weit ein Ablauf (freigabe-ablauf.ts) ist, und danach, wie er ausging. „Anhalten“ und das Verlassen der Seite
 * wirken nach dem laufenden Paket.
 */
function useArbeit({ quelle, datum }: LaufDaten) {
  const router = useRouter();
  const [fortschritt, setFortschritt] = useState<Fortschritt | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const angehalten = useRef(false);
  useEffect(() => {
    angehalten.current = false;
    return () => {
      angehalten.current = true;
    };
  }, []);

  /** `danach` übernimmt das Ergebnis, sobald die Listen neu geladen sind; bis dahin bleiben alle Knöpfe gesperrt */
  async function arbeite<T extends Ende>(text: string, gesamt: number, ablauf: (steuerung: Steuerung) => Promise<T>, danach: (ergebnis: T) => void) {
    angehalten.current = false;
    setNotice(null);
    setFortschritt({ text, fertig: 0, gesamt, haeltAn: false });
    const ergebnis = await ablauf({
      weiter: () => !angehalten.current,
      fortschritt: (fertig) => setFortschritt({ text, fertig, gesamt, haeltAn: angehalten.current }),
    });
    const meldung = await neuLaden(
      ergebnis.meldung,
      () => getFreigabe({ data: { quelle, datum } }),
      () => router.invalidate(),
    );
    danach(ergebnis);
    setFortschritt(null);
    // Bekommt den Fokus: Die Karte mit dem Fortschritt hatte ihn und ist weg
    setNotice({ tone: ergebnis.gelungen ? "ok" : "danger", text: meldung, fokus: true });
  }

  const anhalten = () => {
    angehalten.current = true;
    setFortschritt((stand) => stand && { ...stand, haeltAn: true });
  };
  return { fortschritt, notice, arbeite, anhalten };
}

/**
 * Zustand eines Laufs (#2638): prüfen, auswählen, festschreiben und E-Mails nachholen. Was festgeschrieben ist, bleibt es
 * auch nach dem Anhalten.
 */
export function useFreigabe(lauf: LaufDaten, mailBereit: boolean) {
  const pruefen = useServerFn(checkFreigabe);
  const festschreiben = useServerFn(runFreigabe);
  const nachholen = useServerFn(resendFreigabe);
  const { fortschritt, notice, arbeite, anhalten } = useArbeit(lauf);
  const [pruefung, setPruefung] = useState<Pruefung[] | null>(null);
  const [abgewaehlt, setAbgewaehlt] = useState<ReadonlySet<string>>(new Set());
  const [senden, setSenden] = useState(mailBereit);
  const [ergebnis, setErgebnis] = useState<Awaited<ReturnType<typeof freigeben>>["ergebnis"]>([]);
  const [mailFehler, setMailFehler] = useState<ReadonlyMap<string, string>>(new Map());

  const { quelle, datum } = lauf;
  const { waehlbar, ausgeschlossen } = aufteilen(lauf.entwuerfe, pruefung ?? [], senden);
  const auswahl = waehlbar.filter((e) => !abgewaehlt.has(e.id));

  async function onPruefen() {
    setPruefung(null);
    setErgebnis([]);
    setAbgewaehlt(new Set());
    const ids = lauf.entwuerfe.map((e) => e.id);
    await arbeite(
      "Entwürfe prüfen",
      ids.length,
      async (steuerung) => {
        const { fertig, ...ende } = await arbeiteInPaketen(ids, (teil) => pruefen({ data: { quelle, datum, ids: teil } }), PRUEFEN_JE_AUFRUF, steuerung);
        const text = pruefText(aufteilen(lauf.entwuerfe, fertig, senden));
        return { fertig, meldung: ende.fehler ?? abschlussText(text, ende), gelungen: !ende.fehler };
      },
      // Erst nach dem Neuladen: Die gezeigten Beträge sind so nie älter als der geprüfte Stand, eine spätere Änderung lehnt der Server ab
      ({ fertig }) => fertig.length > 0 && setPruefung(fertig),
    );
  }

  const onFreigeben = () =>
    arbeite(
      senden ? "Festschreiben und senden" : "Festschreiben",
      auswahl.length,
      (steuerung) => freigeben({ lauf, auswahl, senden, aufruf: (data) => festschreiben({ data }), steuerung }),
      (ende) => {
        setPruefung(null);
        setErgebnis(ende.ergebnis);
        setMailFehler(ende.mailFehler);
      },
    );

  const onNachholen = (ids: string[]) =>
    arbeite(
      "E-Mails senden",
      ids.length,
      (steuerung) => nachsenden({ lauf, ids, aufruf: (data) => nachholen({ data }), steuerung }),
      (ende) => setMailFehler((vorher) => new Map([...vorher, ...ende.mailFehler])),
    );

  const umschalten = (id: string) =>
    setAbgewaehlt((vorher) => {
      const neu = new Set(vorher);
      if (!neu.delete(id)) neu.add(id);
      return neu;
    });
  const alle = () => setAbgewaehlt(alleUmschalten({ entwuerfe: lauf.entwuerfe, waehlbar, auswahl }));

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
