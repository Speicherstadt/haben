import { type KeyboardEvent, type PointerEvent, type RefObject, useEffect, useRef, useState } from "react";
import {
  browserStorage,
  clampShare,
  type PreviewConfig,
  type PreviewSide,
  readPreviewShare,
  shareBounds,
  shareForKey,
  writePreviewShare,
} from "../lib/vorschau.ts";

/** Anteil der angehefteten Vorschau; null ist die Breite ab Werk. Beim Ziehen folgt sie der Maus, gemerkt wird sie erst am Ende */
export function usePreviewShare(config: PreviewConfig) {
  const [share, setShare] = useState<number | null>(null);
  // Erst im Browser: localStorage gibt es auf dem Server nicht
  useEffect(() => setShare(readPreviewShare(browserStorage(), config)), [config]);
  const save = (next: number | null) => {
    setShare(next);
    writePreviewShare(browserStorage(), next, config);
  };
  return { share, setShare, save };
}

const shareOf = (pane: HTMLElement, width: number, { gap }: PreviewConfig) => pane.getBoundingClientRect().width / (width - gap);

/**
 * Griff zwischen Formular und angehefteter Vorschau (#3618), Muster „Window Splitter“ der WAI-ARIA APG: ziehen oder
 * Pfeiltasten, Doppelklick oder Enter für die Breite ab Werk. Der Wert ist der Anteil der Vorschau in Prozent. Gemessen
 * wird am Dokument, weil ohne eigene Breite das Stylesheet die Spalten bestimmt.
 */
export function PreviewSplitter({
  layoutRef,
  paneId,
  config,
  side,
  label,
  onDrag,
  onSave,
}: {
  layoutRef: RefObject<HTMLDivElement | null>;
  paneId: string;
  config: PreviewConfig;
  side: PreviewSide;
  label: string;
  onDrag: (share: number) => void;
  onSave: (share: number | null) => void;
}) {
  const drag = useRef<{ offset: number; share: number | null } | null>(null);
  const [percent, setPercent] = useState({ now: 0, min: 0, max: 0 });

  const measure = () => {
    const pane = document.getElementById(paneId);
    const layout = layoutRef.current?.getBoundingClientRect();
    if (!pane || !layout) return null;
    const { left, right } = pane.getBoundingClientRect();
    return { layout, edge: side === "links" ? right : left, share: shareOf(pane, layout.width, config) };
  };

  useEffect(() => {
    const pane = document.getElementById(paneId);
    const layout = layoutRef.current;
    if (!pane || !layout) return;
    const update = () => {
      const width = layout.getBoundingClientRect().width;
      const { min, max } = shareBounds(width, config);
      const whole = (share: number) => Math.round(share * 100);
      setPercent({ now: whole(shareOf(pane, width, config)), min: whole(min), max: whole(max) });
    };
    const observer = new ResizeObserver(update);
    observer.observe(pane);
    observer.observe(layout);
    return () => observer.disconnect();
  }, [layoutRef, paneId, config]);

  const start = (e: PointerEvent<HTMLDivElement>) => {
    const at = measure();
    if (e.button !== 0 || !at) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { offset: e.clientX - at.edge, share: null };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const at = drag.current && measure();
    if (!drag.current || !at) return;
    const edge = e.clientX - drag.current.offset;
    const pane = side === "links" ? edge - at.layout.left : at.layout.right - edge;
    drag.current.share = clampShare(pane / (at.layout.width - config.gap), at.layout.width, config);
    onDrag(drag.current.share);
  };
  // Auch nach dem Abbruch durch den Browser; ein Klick ohne Ziehen merkt sich nichts
  const end = () => {
    if (drag.current?.share != null) onSave(drag.current.share);
    drag.current = null;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const at = measure();
    if (!at || e.ctrlKey || e.metaKey || e.altKey) return;
    const next = shareForKey(e.key, at.share, at.layout.width, config, side);
    if (next === undefined) return;
    e.preventDefault();
    onSave(next);
  };

  return (
    <div
      className="preview-splitter"
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-controls={paneId}
      aria-valuenow={percent.now}
      aria-valuemin={percent.min}
      aria-valuemax={percent.max}
      aria-valuetext={`${percent.now} %`}
      onPointerDown={start}
      onPointerMove={move}
      onLostPointerCapture={end}
      onDoubleClick={() => onSave(null)}
      onKeyDown={onKeyDown}
    >
      <span className="preview-splitter-grip" />
    </div>
  );
}
