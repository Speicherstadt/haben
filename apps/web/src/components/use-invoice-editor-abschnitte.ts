import { useEffect, useState } from "react";
import { fehlerFelder } from "../lib/format.ts";
import type { Aufklappen } from "./firma/EinklappAbschnitt.tsx";
import { ABSCHNITT_ID, abschnitteFuerFelder, type EditorAbschnitt, weitereOffen } from "./invoice-editor-abschnitte.ts";
import type { InvoiceEditorProps } from "./invoice-editor-types.ts";

// Welche eingeklappten Abschnitte des Rechnungs- und Angebotseditors offen stehen (#2457). Der Editor hält den Zustand selbst, damit
// ein Fehler an einem Feld darin den Abschnitt aufklappen kann.

/** `run` aus useAction: führt die Arbeit aus, zeigt einen Fehler als Meldung und sagt, ob es geklappt hat */
type Aktion = (work: () => Promise<unknown>, success?: string) => Promise<boolean>;

type Fokus = { abschnitt: keyof typeof ABSCHNITT_ID; feld: string };

/**
 * Das Feld im Abschnitt: das mit dem Namen des Fehlers (`name`), sonst das erste im Abschnitt. `DatumFeld` schickt den Wert
 * in einem versteckten Feld mit dem Namen; den Fokus nimmt das Textfeld daneben.
 */
function fokussiere({ abschnitt, feld }: Fokus) {
  const inhalt = document.getElementById(ABSCHNITT_ID[abschnitt])?.closest("section")?.querySelector(".form-section-inhalt");
  const benannt = inhalt?.querySelector<HTMLElement>(`[name="${feld}"]`);
  const sichtbar =
    benannt instanceof HTMLInputElement && benannt.type === "hidden" ? benannt.parentElement?.querySelector<HTMLElement>("input:not([type=hidden])") : benannt;
  (sichtbar ?? inhalt?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea"))?.focus();
}

/**
 * `initial` bestimmt den Anfangszustand: Plan und Rabatt stehen offen, wenn sie gesetzt sind, „Weitere Angaben“ bei gesetztem
 * Leistungszeitraum oder wenn „Leistung von“ Pflicht ist (Abschlag mit Teilleistung); die Anhänge stehen zu. Wird die
 * Leistung später Pflicht, klappt „Weitere Angaben“ auf; sonst gewinnt die Wahl der Nutzerin. `run` klappt auf und setzt den
 * Fokus aufs Feld, sobald die Aktion fertig und das Formular wieder frei ist, wenn der Server einen Fehler an einem Feld in einem
 * zugeklappten Abschnitt meldet.
 */
export function useEditorAbschnitte({
  initial,
  kind,
  steuer,
  busy,
  runAction,
}: {
  initial: InvoiceEditorProps["initial"];
  kind: InvoiceEditorProps["kind"];
  steuer: { variant: string | null; advanceType: string };
  busy: boolean;
  runAction: Aktion;
}) {
  // „Leistung von“ ist Pflicht (wie in editorFieldErrors): Dann steht „Weitere Angaben“ offen
  const leistungPflicht = kind === "rechnung" && steuer.variant === "abschlag" && steuer.advanceType === "teilleistung";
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

  /** Eine Aktion; meldet der Server einen Fehler an einem Feld in einem zugeklappten Abschnitt, klappt dieser auf */
  const run: Aktion = (work, success) => runAction(() => mitFeldfehlern(work), success);

  return { abschnitt, aufklappen, run };
}
