import { type FocusEvent, type MouseEvent, type PointerEvent, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import { useTopLayer } from "../lib/use-top-layer.ts";
import { Icon } from "./Icon.tsx";

/** `hover`: nur überfahren, schließt beim Verlassen; `pinned`: angeklickt, bleibt bis Klick daneben, `Esc` oder Tab hinaus */
type PopoverState = "closed" | "hover" | "pinned";

/** Zeit, um mit der Maus in den Text zu wandern, wie beim Flyout der Navigation (WCAG 1.4.13) */
const LEAVE_DELAY = 300;

/**
 * Ein `Status` als Knopf: Er sagt, dass etwas zu klären ist, etwa „2 Warnungen“; die Punkte selbst stehen in einem
 * Popover in der obersten Ebene, ohne die Seite zu verschieben (DESIGN.md › Status). Überfahren zeigt es, Klick, Tippen,
 * `Enter` und `Leertaste` heften es an. Der Inhalt steht immer im DOM und darf Links und Knöpfe haben.
 */
export function StatusPopover({
  status,
  title,
  children,
}: {
  /** Der `Status` mit der Zahl der Punkte als Wort */
  status: ReactNode;
  /** Name des Popovers für Screenreader */
  title: string;
  children: ReactNode;
}) {
  const id = useId();
  const [state, setState] = useState<PopoverState>("closed");
  const open = state !== "closed";
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const close = () => setState("closed");
  const popup = useTopLayer(close, open);
  useDismiss(root, button, open, close);

  useEffect(() => {
    if (!open && popup.current?.matches(":popover-open")) popup.current.hidePopover();
  }, [open, popup]);
  useEffect(() => () => clearTimeout(leaving.current), []);

  const enter = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    clearTimeout(leaving.current);
    if (!open) setState("hover");
  };
  const leave = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && state === "hover") leaving.current = setTimeout(close, LEAVE_DELAY);
  };
  const blur = (event: FocusEvent) => {
    const target = event.relatedTarget as Node | null;
    if (target && !root.current?.contains(target)) close();
  };
  // Ein Knopf darin öffnet etwa eine Rückfrage; die gibt den Fokus dorthin zurück, wo er vorher war, also an den Status
  const leaveContent = (event: MouseEvent) => {
    if (!(event.target as Element).closest("button, a")) return;
    button.current?.focus();
    close();
  };
  const toggle = () => {
    clearTimeout(leaving.current);
    setState(state === "pinned" ? "closed" : "pinned");
  };

  return (
    <div ref={root} className="status-popover" onPointerEnter={enter} onPointerLeave={leave} onBlur={blur}>
      <button ref={button} type="button" className="status-popover-button" aria-expanded={open} aria-controls={id} onClick={toggle}>
        {status}
        {/* Mehrere Karten haben „1 Warnung“: Der Name sagt, zu welcher (WCAG 2.4.6) */}
        <span className="visually-hidden">({title})</span>
        <Icon name="chevron-down" size={16} />
      </button>
      <div ref={popup} id={id} popover="manual" role="dialog" aria-label={title} className="combobox-popup status-popover-popup" onClickCapture={leaveContent}>
        {children}
      </div>
    </div>
  );
}

/** `Esc` schließt auch ein nur überfahrenes Popover und legt den Fokus zurück auf den Knopf, wenn er im Text stand; ebenso ein Klick daneben */
function useDismiss(root: RefObject<HTMLElement | null>, button: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (root.current?.contains(document.activeElement)) button.current?.focus();
      latest.current();
    };
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) latest.current();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, root, button]);
}
