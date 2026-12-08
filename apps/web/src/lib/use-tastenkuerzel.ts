import { useEffect, useRef } from "react";
import { INPUT_SELECTOR, isDialogOpen } from "../components/ConfirmDialog.tsx";
import { rolltWaagrecht } from "./rollbereich.ts";
import { type KuerzelGruppe, meldeKuerzelAn, treffer } from "./tastenkuerzel.ts";

/** Was eine Taste auslöst. `false` heißt: hier nichts zu tun (kein nächster Umsatz), die Taste behält ihre übliche Wirkung. */
export type KuerzelAktion = (event: KeyboardEvent) => unknown;

/** Je Kürzel der Gruppe eine Aktion; Kürzel mit `nurAnzeigen` wertet das Bauteil aus */
export type KuerzelAktionen<G extends KuerzelGruppe> = {
  [Name in keyof G["kuerzel"] as G["kuerzel"][Name] extends { nurAnzeigen: true } ? never : Name]: KuerzelAktion;
};

interface Optionen {
  /** Nur dann wirken die Kürzel und stehen in der Übersicht, etwa nicht bei einem gesperrten Beleg */
  aktiv?: boolean;
  /** Vor allen Bauteilen der Seite auswerten (Suche) */
  capture?: boolean;
}

/**
 * Der eine Weg zu einem Tastenkürzel (DESIGN.md, Tastenkürzel): hängt die Aktionen an die Tasten der Gruppe aus
 * `lib/tastenkuerzel.ts` und meldet die Gruppe bei der Übersicht an, solange das Bauteil auf der Seite steht. So zeigt
 * die Übersicht genau das, was hier wirkt. Eingabefelder, offene Dialoge, Menüs, waagrecht rollende Bereiche und schon
 * verbrauchte Tasten prüft `treffer`.
 */
export function useTastenkuerzel<G extends KuerzelGruppe>(gruppe: G, aktionen: KuerzelAktionen<G>, { aktiv = true, capture = false }: Optionen = {}): void {
  const aktuell = useRef<Record<string, KuerzelAktion | undefined>>(aktionen);
  useEffect(() => {
    aktuell.current = aktionen;
  });

  useEffect(() => {
    if (!aktiv) return;
    const abmelden = meldeKuerzelAn(gruppe);
    function beiTaste(event: KeyboardEvent) {
      const ziel = event.target instanceof Element ? event.target : null;
      const name = treffer(gruppe, event, {
        imFeld: !!ziel?.closest(INPUT_SELECTOR),
        imDialog: isDialogOpen(),
        imMenue: !!ziel?.closest('[role="menu"]'),
        verbraucht: event.defaultPrevented,
        // Nur bei den Pfeilen gemessen: Hier läuft jeder Tastendruck durch
        rolltQuer: (event.key === "ArrowLeft" || event.key === "ArrowRight") && rolltWaagrecht(ziel),
      });
      if (name && aktuell.current[name]?.(event) !== false) event.preventDefault();
    }
    // Eine Gruppe nur zur Anzeige (`nurAnzeigen`, je Textfeld einmal) braucht keinen Hörer
    if (!Object.values(gruppe.kuerzel).some((kuerzel) => !kuerzel.nurAnzeigen)) return abmelden;
    window.addEventListener("keydown", beiTaste, capture);
    return () => {
      window.removeEventListener("keydown", beiTaste, capture);
      abmelden();
    };
  }, [gruppe, aktiv, capture]);
}
