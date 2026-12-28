import type { LayoutAngabe, LayoutRef, LayoutWahl } from "@haben/core";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { getLayoutChoice } from "../server/functions/layouts.ts";

/** Layout, dessen Optionen sich wählen lassen: ein eingebautes oder ein eigenes, das sich selbst beschreibt (#1472) */
export type WaehlbaresLayout = LayoutWahl & { id: string; name: string };

/** Ein eigenes Layout mit seiner Angabe wie ein eingebautes; ohne Angabe undefined */
export const eigenesAlsWahl = (layout: { id: string; name: string; selfDescription: LayoutAngabe | null } | null | undefined): WaehlbaresLayout | undefined =>
  layout?.selfDescription ? { ...layout.selfDescription, id: layout.id, name: layout.name } : undefined;

/** Name und Angabe des eigenen Layouts hinter ref; null beim eingebauten, solange es lädt und wenn das Laden scheitert */
export function useEigenesLayout(ref: LayoutRef) {
  const laden = useServerFn(getLayoutChoice);
  const id = ref.kind === "eigen" ? ref.id : null;
  const [geladen, setGeladen] = useState<{ id: string; name: string; selfDescription: LayoutAngabe | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    const abbruch = new AbortController();
    laden({ data: id, signal: abbruch.signal }).then(
      (layout) => abbruch.signal.aborted || setGeladen(layout && { id, ...layout }),
      // Ohne Antwort zeigt die Spalte, was für jedes Layout gilt; der Server setzt trotzdem nur, was das Layout kennt
      () => undefined,
    );
    return () => abbruch.abort();
  }, [id, laden]);
  return geladen?.id === id ? geladen : null;
}
