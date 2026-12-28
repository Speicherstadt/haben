import type { ReverseChargeIn } from "@haben/core";
import { useState } from "react";
import { useAction } from "../../lib/use-action.ts";
import { useSubmitCheck } from "../../lib/use-submit-check.ts";
import type { JournalVorschau } from "./DatevJournalVorschau.tsx";

type RcBuchung = JournalVorschau["rc"][number];

export type DatevJournal = ReturnType<typeof useDatevJournal>;

export const anbieterName = (b: Pick<RcBuchung, "gegenpartei" | "text">) => b.gegenpartei.trim() || b.text.trim() || null;

/** Noch nicht gebuchte Rechnungen mit demselben Anbieter, `buchung` eingeschlossen; ohne Namen keine */
export function offeneDesAnbieters<T extends Pick<RcBuchung, "gegenpartei" | "text" | "gebucht">>(rc: readonly T[], buchung: T): T[] {
  const name = anbieterName(buchung)?.toLowerCase();
  return name ? rc.filter((b) => !b.gebucht && anbieterName(b)?.toLowerCase() === name) : [];
}

/** Vorschau des Buchens: probeweise gebucht auf dem Server, nach jeder geänderten Auswahl neu zu rechnen */
export function useDatevJournal(rechnen: (faelle: Record<string, ReverseChargeIn>) => Promise<JournalVorschau>) {
  const action = useAction();
  const [aktiv, setAktiv] = useState(false);
  const [vorschau, setVorschau] = useState<JournalVorschau | null>(null);
  const [faelle, setFaelle] = useState<Record<string, ReverseChargeIn>>({});
  // Die Zahlen gelten nur für die Auswahl, mit der sie gerechnet sind
  const [veraltet, setVeraltet] = useState(false);
  const [fokus, setFokus] = useState(false);
  const offen = vorschau?.rc.filter((b) => !b.fall && !faelle[b.externalId]).map((b) => b.externalId) ?? [];
  const pruefung = useSubmitCheck(Object.fromEntries(offen.map((id) => [id, "Wähle den Fall."])));

  const rechne = () =>
    action.run(async () => {
      setVorschau(await rechnen(faelle));
      setVeraltet(false);
    });
  function zuruecksetzen() {
    setAktiv(false);
    setVorschau(null);
    setFaelle({});
    setVeraltet(false);
    action.setNotice(null);
  }
  function starte({ ueberKnopf = false } = {}) {
    setAktiv(true);
    setFokus(ueberKnopf);
    void rechne();
  }
  /** Erst, wenn jeder Fall gewählt ist, sonst lüde der Browser einen ganzen Export umsonst hoch */
  function rechneNeu(): boolean {
    if (!pruefung.check()) return false;
    setFokus(true);
    void rechne();
    return true;
  }
  function setFall(ids: readonly string[], fall: ReverseChargeIn) {
    setFaelle((alt) => ({ ...alt, ...Object.fromEntries(ids.map((id) => [id, fall])) }));
    setVeraltet(true);
  }
  return {
    aktiv,
    starte,
    vorschau,
    ergebnis: veraltet ? null : (vorschau?.ergebnis ?? null),
    faelle,
    setFall,
    offen: offen.length,
    pruefung,
    rechneNeu,
    fokus,
    veralten: () => setVeraltet(true),
    zuruecksetzen,
    action,
  };
}
