import { type ReactNode, useId, useState } from "react";
import { FormDialog } from "./FormDialog.tsx";

/** Bis zu so vielen Einträgen steht die Liste ganz da */
export const ALL_UP_TO = 6;
/** Bis zu so vielen Einträgen klappt der Rest in der Liste auf, darüber öffnet er einen Dialog */
export const INLINE_UP_TO = 20;
/** So viele Einträge stehen vorn, wenn die Liste gekürzt ist */
export const LEADING = 5;

export type TrimMode = "all" | "inline" | "dialog";

/**
 * Wie eine Liste nach ihrer Länge steht (DESIGN.md, Aufklappen, #355): bis 6 ganz, sonst die ersten 5; bis 20 klappt der
 * Rest unter „n weitere“ in der Liste auf, ab 21 stehen alle in einem Dialog, damit die Seite nicht um 16 Zeilen und mehr
 * wächst. Bei 6 lohnt das Kürzen nicht: Die Zeile „1 weitere“ wäre so hoch wie der Eintrag selbst.
 */
export function trimMode(count: number): TrimMode {
  if (count <= ALL_UP_TO) return "all";
  return count <= INLINE_UP_TO ? "inline" : "dialog";
}

/** Wie viele Einträge ohne Klick zu sehen sind */
export const shownAtFirst = (count: number) => (trimMode(count) === "all" ? count : LEADING);

/**
 * Liste, die sich nach ihrer Länge kürzt (`trimMode`). Die Einträge stehen ohne eigenen Rahmen nebeneinander im Elternteil,
 * wie die Zeilen von „Zu erledigen“; für Tabellen ist sie nicht gedacht. `noun` ist die Mehrzahl für „Alle 24 Aufgaben“,
 * `title` die Überschrift des Dialogs.
 */
export function TrimmedList<T>({ items, renderItem, noun, title }: { items: readonly T[]; renderItem: (item: T) => ReactNode; noun: string; title: string }) {
  const [open, setOpen] = useState(false);
  const restId = useId();
  const mode = trimMode(items.length);
  if (mode === "all") return <>{items.map(renderItem)}</>;
  const rest = items.slice(LEADING);
  return (
    <>
      {items.slice(0, LEADING).map(renderItem)}
      {mode === "inline" ? (
        <>
          <button type="button" className="trimmed-more" aria-expanded={open} aria-controls={restId} onClick={() => setOpen(!open)}>
            {rest.length} weitere
          </button>
          {/* Zugeklappt steht der Rest verborgen im Dokument, wie im Abschnitt zum Aufklappen: Die Suche der Seite findet ihn */}
          <div id={restId} className="trimmed-rest" hidden={!open}>
            {rest.map(renderItem)}
          </div>
        </>
      ) : (
        <>
          <button type="button" className="link-button trimmed-all" aria-haspopup="dialog" onClick={() => setOpen(true)}>
            Alle {items.length} {noun}
          </button>
          <FormDialog open={open} title={title} onClose={() => setOpen(false)}>
            <form method="dialog" className="trimmed-dialog">
              <div className="trimmed-dialog-items">{items.map(renderItem)}</div>
              <div className="actions">
                <button type="submit" className="btn">
                  Schließen
                </button>
              </div>
            </form>
          </FormDialog>
        </>
      )}
    </>
  );
}
