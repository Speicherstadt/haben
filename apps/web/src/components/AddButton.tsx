import { Icon } from "./Icon.tsx";

/**
 * Leiser Knopf mit Plus, der etwas ergänzt: Überschrift, Zwischensumme, Gesamtrabatt, Beschreibung, Alternative (#355).
 * `flush` rückt ihn so ein, dass sein Plus in der Flucht des Felds darüber steht; `name` ersetzt den sichtbaren Text als
 * Namen, wenn der allein nicht reicht („Position mit Überschrift hinzufügen“ statt „Überschrift“). `fokus` nennt, was danach
 * den Fokus nimmt, etwa das neue Feld
 */
export function AddButton(props: { onClick: () => void; children: string; flush?: boolean; name?: string; fokus?: () => HTMLElement | null | undefined }) {
  const { onClick, children, flush = false, name, fokus } = props;
  return (
    <div className={flush ? "line-add line-add-flush" : "line-add"}>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        aria-label={name}
        onClick={() => {
          onClick();
          // Das Neue steht erst nach dem Zeichnen da; der Knopf selbst kann dann fehlen (Zwischensumme)
          if (fokus) requestAnimationFrame(() => fokus()?.focus());
        }}
      >
        <Icon name="plus" size={16} /> {children}
      </button>
    </div>
  );
}
