import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { PlaceholderGroup, PlaceholderItem } from "../lib/placeholders.ts";
import { Icon } from "./Icon.tsx";
import { useSchwebendeLage } from "./MoreActionsMenu.tsx";
import { useSheet } from "./OptionSheet.tsx";

/** Die Punkte genau dieses Menüs, ohne die eines Untermenüs darin */
function itemsOf(menu: Element | null): HTMLElement[] {
  if (!menu) return [];
  return [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')].filter((item) => item.closest('[role="menu"]') === menu);
}

/** Wert rechts im Punkt: der im Beleg, „noch leer“ ohne Wert; ohne Beleg (Einstellungen) nichts */
function PlaceholderValue({ value }: { value: string | undefined }) {
  if (value === undefined) return null;
  return value ? <span className="placeholder-value">{value}</span> : <span className="placeholder-value placeholder-empty">noch leer</span>;
}

/** Name, Wert und Bezeichnung eines Platzhalters; dieselbe Zeile im Menü und in der Liste nach „{“, dort mit der Gruppe */
export function PlaceholderLine({ item, group }: { item: PlaceholderItem; group?: string }) {
  return (
    <span className="placeholder-line">
      <span className="placeholder-key">{`{${item.key}}`}</span>
      <PlaceholderValue value={item.value} />
      <span className="placeholder-meta">
        <span className="placeholder-label">
          {item.label}
          {item.description && ` (${item.description})`}
        </span>
        {group && <span className="placeholder-group-name">{group}</span>}
      </span>
    </span>
  );
}

/**
 * Leiser Knopf „{ } Platzhalter“ in der Zeile des Feldnamens (DESIGN.md, Platzhalter am Feld). Er öffnet ein Menü nach dem
 * Muster „Menu Button“ der WAI-ARIA APG wie `MoreActionsMenu`. Mit mehreren Gruppen ist es zweistufig: am Desktop ein
 * Untermenü neben der Gruppe (Pfeil rechts, Enter oder Überfahren öffnet, Pfeil links und Esc schließen), am Handy
 * wechselt dasselbe Menü die Ebene, mit „Zurück“ als erstem Punkt. Ein Platzhalter schließt das Menü und geht an `onPick`;
 * das Feld setzt ihn ein und nimmt den Fokus.
 */
export function PlaceholderMenu({ name, groups, onPick }: { name: string; groups: readonly PlaceholderGroup[]; onPick: (key: string) => void }) {
  const m = usePlaceholderMenu(groups, onPick);
  const { open, group, drill, nested, menuId, container, trigger, menu, lage, pick, openGroup, back } = m;
  return (
    <div ref={container} className="more-actions-menu placeholder-menu">
      <button
        ref={trigger}
        type="button"
        className="btn btn-ghost placeholder-trigger"
        aria-label={`Platzhalter für ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        // Die Auswahl im Feld bleibt beim Klick erhalten; dort setzt das Feld den Platzhalter ein
        onMouseDown={(event) => event.preventDefault()}
        onClick={m.toggle}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          m.openAt(event.key === "ArrowUp");
        }}
      >
        <span className="placeholder-braces" aria-hidden="true">
          {"{ }"}
        </span>
        <span className="placeholder-trigger-text">Platzhalter</span>
      </button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label={`Platzhalter für ${name}`}
          className="split-menu placeholder-list"
          style={lage}
          onKeyDown={m.onKeyDown}
        >
          {!nested ? (
            <PlaceholderItems items={groups[0]?.items ?? []} onPick={pick} />
          ) : drill && group !== null ? (
            <>
              <button type="button" role="menuitem" tabIndex={-1} className="placeholder-back" onClick={() => back(group)}>
                <Icon name="chevron-left" size={16} />
                <span>Zurück</span>
                <span className="placeholder-label">{groups[group]!.label}</span>
              </button>
              <PlaceholderItems items={groups[group]!.items} onPick={pick} />
            </>
          ) : (
            groups.map((g, index) => (
              <GroupItem
                key={g.label}
                id={groupItemId(menuId, index)}
                subId={subId(menuId, index)}
                index={index}
                group={g}
                open={!drill && group === index}
                drill={drill}
                onOpen={openGroup}
                onPick={pick}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}

/** Zustand des Menüs: offen, offene Gruppe (am Desktop das Untermenü, am Handy die Ebene) und die Tasten darin */
function usePlaceholderMenu(groups: readonly PlaceholderGroup[], onPick: (key: string) => void) {
  const [open, setOpen] = useState(false);
  const [focusLast, setFocusLast] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const drill = useSheet();
  const nested = groups.length > 1;
  const [group, setGroup] = useState<number | null>(null);
  const lage = useSchwebendeLage(open, trigger, menu, drill ? group : null);

  const close = (focusTrigger: boolean) => {
    setOpen(false);
    setGroup(null);
    if (focusTrigger) trigger.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const items = itemsOf(menu.current);
    (focusLast ? items.at(-1) : items[0])?.focus();
    const outside = (event: PointerEvent) => {
      if (container.current?.contains(event.target as Node)) return;
      setOpen(false);
      setGroup(null);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, focusLast]);

  // Fokus, der erst nach dem Wechsel der Ebene ein Ziel hat; der Punkt, der ihn hatte, ist dann schon fort
  const focusNext = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    focusNext.current?.();
    focusNext.current = null;
  });

  /** Gruppe öffnen; mit der Tastatur steht der Fokus danach auf ihrem ersten Platzhalter (am Handy nach „Zurück“) */
  const openGroup = (index: number, focus: boolean) => {
    setGroup(index);
    if (focus) focusNext.current = () => itemsOf(document.getElementById(subId(menuId, index)) ?? menu.current)[drill ? 1 : 0]?.focus();
  };

  const back = (index: number) => {
    setGroup(null);
    focusNext.current = () => document.getElementById(groupItemId(menuId, index))?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = (document.activeElement as HTMLElement | null)?.closest('[role="menu"]') ?? menu.current;
    const inSub = nested && group !== null && current !== menu.current;
    const handled = menuKey(event.key, {
      items: itemsOf(current),
      group,
      inSub,
      drill,
      // Im Menü der Gruppen schließt der Schritt zur nächsten Gruppe das offene Untermenü
      beforeMove: () => nested && !drill && !inSub && setGroup(null),
      openGroup: (index) => openGroup(index, true),
      back,
      close,
    });
    if (!handled) return;
    event.preventDefault();
    event.stopPropagation();
  };

  return {
    open,
    group,
    drill,
    nested,
    menuId,
    container,
    trigger,
    menu,
    lage,
    onKeyDown,
    openGroup,
    back,
    pick: (key: string) => {
      close(false);
      onPick(key);
    },
    toggle: () => {
      setFocusLast(false);
      setGroup(null);
      setOpen((was) => !was);
    },
    openAt: (last: boolean) => {
      setFocusLast(last);
      setOpen(true);
    },
  };
}

/** Eine Taste im Menü; true, wenn das Menü sie verbraucht hat */
function menuKey(
  key: string,
  m: {
    items: HTMLElement[];
    group: number | null;
    inSub: boolean;
    drill: boolean;
    beforeMove: () => void;
    openGroup: (index: number) => void;
    back: (index: number) => void;
    close: (focusTrigger: boolean) => void;
  },
): boolean {
  const at = m.items.indexOf(document.activeElement as HTMLElement);
  const target = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: m.items.length - 1 }[key];
  if (target !== undefined) {
    m.beforeMove();
    m.items[(target + m.items.length) % m.items.length]?.focus();
    return true;
  }
  const groupIndex = Number((document.activeElement as HTMLElement | null)?.dataset.group);
  if (key === "ArrowRight" && Number.isInteger(groupIndex)) m.openGroup(groupIndex);
  else if (key === "ArrowLeft" && m.group !== null && (m.inSub || m.drill)) m.back(m.group);
  else if (key === "Escape" && m.inSub && !m.drill && m.group !== null) m.back(m.group);
  else if (key === "Escape") m.close(true);
  else {
    if (key === "Tab") m.close(false);
    return false;
  }
  return true;
}

const groupItemId = (menuId: string, index: number) => `${menuId}-gruppe-${index}`;
const subId = (menuId: string, index: number) => `${menuId}-unter-${index}`;

function PlaceholderItems({ items, onPick }: { items: readonly PlaceholderItem[]; onPick: (key: string) => void }) {
  return items.map((item) => (
    <button key={item.key} type="button" role="menuitem" tabIndex={-1} className="placeholder-item" onClick={() => onPick(item.key)}>
      <PlaceholderLine item={item} />
    </button>
  ));
}

/** Eine Gruppe im Menü: am Desktop mit Untermenü daneben, am Handy führt sie auf die Ebene ihrer Platzhalter */
function GroupItem(props: {
  id: string;
  subId: string;
  index: number;
  group: PlaceholderGroup;
  open: boolean;
  drill: boolean;
  onOpen: (index: number, focus: boolean) => void;
  onPick: (key: string) => void;
}) {
  const { id, subId, index, group, open, drill, onOpen, onPick } = props;
  const sub = useRef<HTMLDivElement>(null);
  const { side, shift } = useFlyoutPlacement(open, sub);
  return (
    <div role="none" className="placeholder-group" onMouseEnter={drill ? undefined : () => onOpen(index, false)}>
      <button
        id={id}
        type="button"
        role="menuitem"
        tabIndex={-1}
        data-group={index}
        aria-haspopup={drill ? undefined : "menu"}
        aria-expanded={drill ? undefined : open}
        aria-controls={open ? subId : undefined}
        onClick={() => onOpen(index, true)}
      >
        <span>{group.label}</span>
        <span className="placeholder-count">{group.items.length}</span>
        <Icon name="chevron-right" size={16} />
      </button>
      {open && (
        <div
          ref={sub}
          id={subId}
          role="menu"
          aria-label={group.label}
          className="split-menu placeholder-list placeholder-flyout"
          data-seite={side}
          style={{ top: -4 - shift }}
        >
          <PlaceholderItems items={group.items} onPick={onPick} />
        </div>
      )}
    </div>
  );
}

/**
 * Das Untermenü steht rechts neben dem Menü, links, wenn es rechts nicht ins Fenster passt; reicht es unten aus dem
 * Fenster, rückt es so weit nach oben, wie es geht
 */
function useFlyoutPlacement(open: boolean, sub: React.RefObject<HTMLDivElement | null>): { side: "rechts" | "links"; shift: number } {
  const [placement, setPlacement] = useState<{ side: "rechts" | "links"; shift: number }>({ side: "rechts", shift: 0 });
  useLayoutEffect(() => {
    const flyout = sub.current;
    const item = flyout?.parentElement?.getBoundingClientRect();
    const parent = flyout?.parentElement?.closest('[role="menu"]')?.getBoundingClientRect();
    if (!open || !flyout || !item || !parent) return;
    const side = parent.right + 8 + flyout.offsetWidth > document.documentElement.clientWidth - 8 ? "links" : "rechts";
    const overflow = item.top - 4 + flyout.offsetHeight - (window.innerHeight - 8);
    setPlacement({ side, shift: Math.max(0, Math.min(overflow, item.top - 4 - 8)) });
  }, [open, sub]);
  return placement;
}
