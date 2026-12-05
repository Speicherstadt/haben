import { useEffect, useState } from "react";
import { fehlerFelder } from "../lib/format.ts";
import type { Aufklappen } from "./firma/EinklappAbschnitt.tsx";
import { ABSCHNITT_ID, abschnitteFuerFelder, type EditorAbschnitt, weitereOffen } from "./invoice-editor-abschnitte.ts";
import type { InvoiceEditorProps } from "./invoice-editor-types.ts";

// Welche eingeklappten Abschnitte des Rechnungs- und Angebotseditors offen stehen (#2457). Der Editor hält den Zustand selbst, damit
// ein Fehler an einem Feld darin den Abschnitt aufklappen kann.

type Fokus = { abschnitt: keyof typeof ABSCHNITT_ID; feld: string };

/** Das Feld im Abschnitt: das mit dem Namen des Fehlers (`name`), sonst das erste im Abschnitt */
function fokussiere({ abschnitt, feld }: Fokus) {
  const inhalt = document.getElementById(ABSCHNITT_ID[abschnitt])?.closest("section")?.querySelector(".form-section-inhalt");
  (inhalt?.querySelector<HTMLElement>(`[name="${feld}"]`) ?? inhalt?.querySelector<HTMLElement>("input, select, textarea"))?.focus();
}

/**
 * `initial` bestimmt den Anfangszustand: Plan und Rabatt stehen offen, wenn sie gesetzt sind, „Weitere Angaben“ bei gesetztem
 * Leistungszeitraum oder wenn „Leistung von“ Pflicht ist (`leistungPflicht`: Abschlag mit Teilleistung); die Anhänge stehen zu. Wird die
 * Leistung später Pflicht, klappt „Weitere Angaben“ auf; sonst gewinnt die Wahl der Nutzerin. `mitFeldfehlern` klappt auf und setzt den
 * Fokus aufs Feld, sobald die Aktion fertig und das Formular wieder frei ist, wenn der Server einen Fehler an einem Feld in einem
 * zugeklappten Abschnitt meldet.
 */
export function useEditorAbschnitte({ initial, leistungPflicht, busy }: { initial: InvoiceEditorProps["initial"]; leistungPflicht: boolean; busy: boolean }) {
  const [offen, setOffen] = useState<Record<EditorAbschnitt, boolean>>(() => ({
    weitere: weitereOffen(initial.serviceFrom ?? "", initial.serviceTo ?? "", leistungPflicht),
    plan: (initial.paymentPlan?.length ?? 0) > 0,
    anhaenge: false,
    rabatt: Boolean(initial.discount),
  }));
  const [fokus, setFokus] = useState<Fokus | null>(null);

  useEffect(() => {
    if (leistungPflicht) setOffen((aktuell) => (aktuell.weitere ? aktuell : { ...aktuell, weitere: true }));
  }, [leistungPflicht]);

  // Erst wenn die Felder nicht mehr gesperrt sind: Ein gesperrtes Feld nimmt den Fokus nicht an
  useEffect(() => {
    if (busy || !fokus) return;
    setFokus(null);
    fokussiere(fokus);
  }, [busy, fokus]);

  const aufklappen = (ids: readonly EditorAbschnitt[]) => setOffen((aktuell) => ({ ...aktuell, ...Object.fromEntries(ids.map((id) => [id, true])) }));
  const abschnitt = (id: EditorAbschnitt): Aufklappen => ({ offen: offen[id], onOffen: (neu) => setOffen((aktuell) => ({ ...aktuell, [id]: neu })) });

  async function mitFeldfehlern<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      const treffer = abschnitteFuerFelder(fehlerFelder(error));
      if (treffer[0]) {
        aufklappen(treffer.map((t) => t.abschnitt));
        setFokus(treffer[0]);
      }
      throw error;
    }
  }

  return { abschnitt, aufklappen, mitFeldfehlern };
}
