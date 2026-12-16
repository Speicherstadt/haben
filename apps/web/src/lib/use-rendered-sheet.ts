import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DocumentPreview } from "../server/modules/rechnungen/index.ts";
import { afterRender, errorApplies, nextStep, previewFailure, rememberSheet, renderDelay } from "./vorschau-render.ts";

export type LoadedSheet = Omit<DocumentPreview, "svg" | "ms"> & { url: string };

/** Server-Funktion, die das Blatt aus dem Stand des Formulars setzt: renderDocumentPreview, renderDunningPreview */
export type SheetRenderer<I> = (options: { data: I }) => Promise<DocumentPreview>;

/**
 * Hält das gesetzte Blatt zum Formular aktuell, solange die Vorschau zu sehen ist. Was während eines Laufs veraltet, wird
 * verworfen; bis das neue Bild dekodiert ist, bleibt das alte stehen, damit nichts flackert. Die letzten Blätter bleiben
 * gemerkt: Kehrt das Formular zu einem ihrer Stände zurück (Esc nach einer Probe der Schrift), steht es sofort wieder da.
 */
export function useRenderedSheet<I>(renderer: SheetRenderer<I>, input: I, revision: string | null, previewing = false) {
  const render = useServerFn(renderer);
  const [sheet, setSheet] = useState<LoadedSheet | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [outdated, setOutdated] = useState(false);
  const latest = useRef(0);
  const lastMs = useRef(0);
  const url = useRef<string | null>(null);
  const key = JSON.stringify([input, revision]);
  const current = useRef(input);
  current.current = input;
  const currentKey = useRef(key);
  currentKey.current = key;
  const previewingRef = useRef(previewing);
  previewingRef.current = previewing;
  const again = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const loadRef = useRef<() => Promise<void>>(async () => {});

  const remembered = useRef(new Map<string, LoadedSheet>());

  /** Zeigt ein Blatt; das bisher gezeigte gibt seine Adresse frei, wenn es nicht mehr gemerkt ist */
  const show = useCallback((entry: LoadedSheet) => {
    const prev = url.current;
    url.current = entry.url;
    if (prev && prev !== entry.url && ![...remembered.current.values()].some((other) => other.url === prev)) URL.revokeObjectURL(prev);
    setSheet(entry);
    setFailure(null);
  }, []);

  const load = useCallback(async () => {
    const run = ++latest.current;
    const requested = currentKey.current;
    try {
      const { svg, ms, ...rest } = await render({ data: current.current });
      if (run !== latest.current) return;
      const next = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      const image = new Image();
      image.src = next;
      await image.decode().catch(() => undefined);
      if (run !== latest.current) return URL.revokeObjectURL(next);
      const entry = { ...rest, url: next };
      for (const evicted of rememberSheet(remembered.current, requested, entry)) if (evicted.url !== url.current) URL.revokeObjectURL(evicted.url);
      lastMs.current = ms;
      // Wer während eines Laufs weitertippt, sieht bei langsamen den Knopf, bei schnellen setzt Haben gleich neu
      const folge = afterRender(requested, currentKey.current, ms, remembered.current.has(currentKey.current), previewingRef.current);
      if (folge === "discard") return;
      show(entry);
      setOutdated(folge === "knopf");
      clearTimeout(again.current);
      if (folge === "neu") again.current = setTimeout(() => void loadRef.current(), renderDelay(ms));
    } catch (error) {
      if (errorApplies(requested, currentKey.current, run === latest.current)) setFailure(previewFailure(error));
    }
  }, [render, show]);
  loadRef.current = load;

  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (shown.current === key) return;
    const first = shown.current === null;
    shown.current = key;
    if (first) {
      void load();
      return;
    }
    const entry = remembered.current.get(key);
    const step = nextStep({ remembered: entry !== undefined, lastMs: lastMs.current, previewing: previewingRef.current });
    if (entry && step === "remembered") {
      // Läufe für andere Stände (die zurückgenommene Probe) dürfen weder Blatt noch Fehler zeigen
      latest.current++;
      clearTimeout(again.current);
      show(entry);
      setOutdated(false);
      return;
    }
    if (step === "button") {
      setOutdated(true);
      return;
    }
    const timer = setTimeout(() => void load(), renderDelay(lastMs.current));
    return () => clearTimeout(timer);
  }, [key, load, show]);

  useEffect(
    () => () => {
      latest.current++;
      clearTimeout(again.current);
      for (const entry of remembered.current.values()) URL.revokeObjectURL(entry.url);
      if (url.current) URL.revokeObjectURL(url.current);
    },
    [],
  );

  return { sheet, failure, outdated, refresh: load };
}
