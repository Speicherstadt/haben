import type { LayoutAngabe, LayoutRef, LayoutWahl } from "@haben/core";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { getLayoutChoice } from "../server/functions/layouts.ts";

/** Layout, dessen Optionen sich wählen lassen: ein eingebautes oder ein eigenes, das sich selbst beschreibt (#1472) */
export type WaehlbaresLayout = LayoutWahl & { id: string; name: string };

/** Ein eigenes Layout mit seiner Angabe wie ein eingebautes; ohne Angabe undefined */
export const eigenesAlsWahl = (layout: { id: string; name: string; selfDescription: LayoutAngabe | null } | null | undefined): WaehlbaresLayout | undefined =>
  layout?.selfDescription ? { ...layout.selfDescription, id: layout.id, name: layout.name } : undefined;

interface Geladen {
  id: string;
  /** null = das Laden ist gescheitert oder das Layout gibt es nicht mehr */
  layout: { id: string; name: string; selfDescription: LayoutAngabe | null } | null;
}

/** Name und Angabe des eigenen Layouts hinter ref; beim eingebauten bleibt layout null und stand „fertig“ */
export function useEigenesLayout(ref: LayoutRef) {
  const laden = useServerFn(getLayoutChoice);
  const id = ref.kind === "eigen" ? ref.id : null;
  const [geladen, setGeladen] = useState<Geladen | null>(null);
  const [versuch, setVersuch] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: versuch lädt auf „Erneut versuchen“ noch einmal
  useEffect(() => {
    if (!id) return;
    const abbruch = new AbortController();
    const setzen = (layout: Geladen["layout"]) => abbruch.signal.aborted || setGeladen({ id, layout });
    laden({ data: id, signal: abbruch.signal }).then(
      (antwort) => setzen(antwort && { id, ...antwort }),
      () => setzen(null),
    );
    return () => abbruch.abort();
  }, [id, laden, versuch]);
  const aktuell = id !== null && geladen?.id === id ? geladen : null;
  const stand = !id || aktuell?.layout ? "fertig" : aktuell ? "gescheitert" : "laedt";
  const nochmal = () => {
    setGeladen(null);
    setVersuch((anzahl) => anzahl + 1);
  };
  return { layout: aktuell?.layout ?? null, stand, nochmal } as const;
}
