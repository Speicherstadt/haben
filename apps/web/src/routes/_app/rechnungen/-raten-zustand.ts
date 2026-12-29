import { addMonthsAnchored, anWerktagen, type RatenAbstand, ratenVorschlag } from "@haben/core";
import { useState } from "react";
import type { getRatenzahlungVorschlag } from "../../../server/functions/ratenzahlung.ts";
import { type RatenZeile, type Teilung, teilungFehler, teilungWerte, vorgabeAnzahl, zeilenAus } from "./-raten-formular.ts";

/*
 * Zustand der Seite „Ratenzahlung vereinbaren“ (#4065). Eine eigene Datei, weil `Raten` in der Routendatei diesen Hook samt
 * Ratenberechnung in den Code beim Start zöge (docs/entwicklung.md, Code beim Start).
 */

export type Vorschlag = Awaited<ReturnType<typeof getRatenzahlungVorschlag>>;
export type Raten = ReturnType<typeof useRaten>;

/** Der nächste Monatserste, der übliche erste Termin */
const naechsterErster = (today: string) => addMonthsAnchored(today, 1, 1);

/** Aufteilung und die Raten daraus; jede Änderung oben rechnet die Zeilen neu, danach bleibt jede Zeile änderbar */
export function useRaten({ open, today, bundesland }: Vorschlag) {
  const [teilung, setTeilung] = useState<Teilung>({ art: "anzahl", wert: vorgabeAnzahl(open) });
  const [ersterTermin, setErsterTermin] = useState(() => naechsterErster(today));
  const [abstand, setAbstand] = useState<RatenAbstand>("monat");
  const berechnet = (plan: { teilung: Teilung; ersterTermin: string; abstand: RatenAbstand }) =>
    plan.ersterTermin && !teilungFehler(plan.teilung, open)
      ? zeilenAus(anWerktagen(ratenVorschlag({ open, ersterTermin: plan.ersterTermin, abstand: plan.abstand, ...teilungWerte(plan.teilung) }), bundesland))
      : null;
  const [zeilen, setZeilen] = useState<RatenZeile[]>(() => berechnet({ teilung, ersterTermin, abstand }) ?? []);
  const [vonHand, setVonHand] = useState(false);
  const plan = { teilung, ersterTermin, abstand };
  return {
    ...plan,
    zeilen,
    /** Eine Zeile ist von Hand geändert: Das nächste `aendern` ersetzt sie */
    vonHand,
    zeilenVonHand(neu: RatenZeile[]) {
      setZeilen(neu);
      setVonHand(true);
    },
    /** Unfertiges („1“ auf dem Weg zu „12“) lässt die Zeilen stehen */
    aendern(neu: Partial<typeof plan>) {
      const naechster = { ...plan, ...neu };
      setTeilung(naechster.teilung);
      setErsterTermin(naechster.ersterTermin);
      setAbstand(naechster.abstand);
      const neueZeilen = berechnet(naechster);
      if (!neueZeilen) return;
      setZeilen(neueZeilen);
      setVonHand(false);
    },
  };
}
