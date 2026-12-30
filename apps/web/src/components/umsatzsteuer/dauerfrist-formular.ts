import { amountError, formatDecimal, isQuarter, parseEuro, periodLabel, type VatPeriod } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { elsterNotice, type ElsterKind } from "../../lib/elster.ts";
import { meldungMitFokus } from "../../lib/fokus-woanders.ts";
import { useAction } from "../../lib/use-action.ts";
import { useElsterAuftrag } from "../../lib/use-elster-auftrag.ts";
import { useFokusNachSperre } from "../../lib/use-fokus-nach-sperre.ts";
import { zuletztFokussiert } from "../../lib/zuletzt-fokussiert.ts";
import { saveVatDauerfrist, submitVatDauerfrist, type getVatPeriod } from "../../server/functions/vat.ts";

export type Overview = Awaited<ReturnType<typeof getVatPeriod>>["dauerfrist"];

/** Stand von Hand: besteht die Verlängerung, und ab welchem Zeitraum (`fromMonth`, null für den ersten des Jahres)? */
export interface VonHand {
  active: boolean;
  fromMonth: number | null;
}

/** Volle Euro für Kz 38: „4000“ oder „4.000,00“; Cent sind nicht erlaubt */
export function wholeEuros(value: string): number | null {
  const cents = parseEuro(value);
  return cents !== null && cents >= 0 && cents % 100 === 0 ? cents : null;
}

export const BETRAG_NAME = "Sondervorauszahlung (Kz 38, volle Euro)";

/** Fehler am Betrag, null, wenn er stimmt */
export const betragFehler = (value: string) => (wholeEuros(value) === null ? amountError("die Sondervorauszahlung in vollen Euro", 400_000) : null);

/** „Juni 2026“ oder „das 3. Quartal 2026“, nach „Voranmeldung für“ */
export const fuerZeitraum = (period: VatPeriod) => `${isQuarter(period) ? "das " : ""}${periodLabel(period)}`;

/** Erster verlängerter Zeitraum in Worten, wenn es nicht der erste des Jahres ist (#2788) */
export const spaetererBeginn = ({ beginn, zeitraeume }: Overview) => (beginn && beginn.month !== zeitraeume[0]?.period.month ? fuerZeitraum(beginn) : null);

/** Meldet der Antrag eine Sondervorauszahlung an? Nur dann steht der Betrag über ihm, mit dem Vorschlag */
const antragMeldetBetrag = ({ beginn, termin }: Overview) => beginn !== null && termin !== null;

/** Betrag, solange niemand etwas eingibt: der eingetragene, sonst der Vorschlag für den Antrag; leer, wenn der ihn nicht meldet (#2788) */
export function vorbelegterBetrag(overview: Overview): string {
  const betrag = overview.own?.sondervorauszahlung ?? (antragMeldetBetrag(overview) ? (overview.vorschlag?.betrag ?? 0) : null);
  return betrag === null ? "" : formatDecimal(betrag);
}

/** Vorbelegung: der eingetragene Beginn, sonst der erste Zeitraum des Jahres bzw. der Gründung (#2788) */
function eingetragen({ active, own, beginn, zeitraeume }: Overview): VonHand {
  const ab = active ? zeitraeume.find((z) => z.period.month === beginn?.month) : undefined;
  return { active: own?.active ?? true, fromMonth: ab?.fromMonth ?? null };
}

/** Meldung nach „Stand speichern“; `ab` ist der gewählte Zeitraum */
export function gespeichert(year: number, { active, fromMonth }: VonHand, ab: VatPeriod | undefined): string {
  if (!active) return `Dauerfristverlängerung ab ${year} beendet.`;
  return fromMonth !== null && ab
    ? `Dauerfristverlängerung ab der Voranmeldung für ${fuerZeitraum(ab)} eingetragen.`
    : `Dauerfristverlängerung für ${year} eingetragen.`;
}

/**
 * Eingaben und Aktionen der Karte: Antrag über ELSTER und Eintrag von Hand teilen den Betrag der Sondervorauszahlung. Nach
 * einer Aktion bleiben die Felder gesperrt, bis der neue Stand da ist (`sync`): Sonst zeigte die Auswahl kurz den alten
 * Beginn, und ein zweiter Klick auf „Stand speichern“ trüge ihn wieder ein.
 */
export function useDauerfristFormular(overview: Overview) {
  const router = useRouter();
  const submit = useServerFn(submitVatDauerfrist);
  const abwarten = useElsterAuftrag();
  const save = useServerFn(saveVatDauerfrist);
  const antrag = useAction();
  const manual = useAction();
  const busy = antrag.busy || manual.busy;
  useFokusNachSperre(busy);
  const { year, beginn, zeitraeume } = overview;
  const antragMitBetrag = antragMeldetBetrag(overview);
  // Unberührt folgt der Betrag der Übersicht, etwa wenn die Karte daneben den Voranmeldungszeitraum umstellt
  const [eingegeben, setAmount] = useState<string | null>(null);
  const amount = eingegeben ?? vorbelegterBetrag(overview);
  const [berichtigt, setBerichtigt] = useState(overview.sent);
  // Unberührt folgt das Formular dem Eintrag, auch nach dem Senden: Sonst überschriebe „Stand speichern“ den neuen Beginn
  const [eingabe, setEingabe] = useState<VonHand | null>(null);
  // Nach einem Wechsel des Voranmeldungszeitraums gibt es den gewählten Beginn vielleicht nicht mehr
  const hand = eingabe && (!eingabe.active || zeitraeume.some((z) => z.fromMonth === eingabe.fromMonth)) ? eingabe : eingetragen(overview);
  const gewaehlt = zeitraeume.find((z) => z.fromMonth === hand.fromMonth);
  const handMitBetrag = hand.active && gewaehlt !== undefined && gewaehlt.termin !== null;
  const betrag = wholeEuros(amount);

  const senden = (kind: ElsterKind, pin?: string) =>
    antrag.run(async () => {
      const angaben = { sondervorauszahlung: antragMitBetrag ? betrag : null, berichtigt: antragMitBetrag && berichtigt };
      const result = await abwarten(submit({ data: { year, kind, pin, ...angaben, gezeigterBeginn: beginn?.month } }));
      await router.invalidate({ sync: true });
      if (result.ok && kind === "send") setEingabe(null);
      const spaeter = spaetererBeginn(overview);
      const notice = elsterNotice(
        kind,
        result,
        `${antragMitBetrag ? "Sondervorauszahlung angemeldet" : "Dauerfristverlängerung beantragt"} und ${spaeter ? `ab der Voranmeldung für ${spaeter}` : `für ${year}`} eingetragen.`,
      );
      antrag.setNotice(result.euerHinweis && notice ? { tone: "info", text: `${notice.text}\n${result.euerHinweis}` } : notice);
    });

  const speichern = () =>
    manual.run(async () => {
      const { active, fromMonth } = hand;
      const feld = zuletztFokussiert();
      const { euerHinweis } = await save({ data: { year, active, sondervorauszahlung: handMitBetrag ? betrag : null, fromMonth: active ? fromMonth : null } });
      await router.invalidate({ sync: true });
      setEingabe(null);
      // Beendet hat das Jahr keinen Betrag mehr; wer den Haken wieder setzt, findet ihn noch vor
      if (!active) setAmount(amount);
      const text = gespeichert(year, hand, gewaehlt?.period);
      // Mit dem Eintrag kann der Betrag über den Antrag wechseln: Wer im Feld Enter drückte, verlöre sonst den Fokus
      const meldung = feld && !feld.isConnected ? meldungMitFokus(text, feld) : { tone: "ok" as const, text };
      manual.setNotice(euerHinweis ? { ...meldung, tone: "info", text: `${text}\n${euerHinweis}` } : meldung);
    });

  return {
    busy,
    antrag,
    manual,
    antragMitBetrag,
    amount,
    setAmount,
    betrag,
    berichtigt,
    setBerichtigt,
    hand,
    setHand: setEingabe,
    handMitBetrag,
    senden,
    speichern,
  };
}

export type DauerfristFormular = ReturnType<typeof useDauerfristFormular>;
