import { type Announcements, closestCenter, DndContext, type DragEndEvent, MeasuringStrategy, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { type ListBlock, listBlocks, moveBlock } from "@haben/core";
import { type CSSProperties, type PointerEventHandler, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";

/*
 * Listen umsortieren (#358): Ziehen am Griff und „Nach oben“/„Nach unten“ im Menü des Griffs, für Positionen eines
 * Belegs. dnd-kit steckt nur hier; die Editoren kennen useSortableList, SortableList und SortableBlock, damit sich die
 * Bibliothek tauschen lässt. Ziehen braucht einen Weg ohne Ziehen (WCAG 2.5.7): das Menü, auch für Tastatur und
 * Screenreader. Ein Block (im Angebot eine Hauptposition mit ihren Alternativen) wandert immer ganz.
 */

export interface SortableListBlock extends ListBlock {
  /** Schlüssel des ersten Elements, die ID des Blocks beim Ziehen */
  id: string;
  index: number;
}

export interface SortableList {
  /** Blöcke zum Zeigen; beim Ziehen einer ganzen Einheit (Gruppe, #2259) ist sie ein Block */
  blocks: SortableListBlock[];
  /** Block `from` an die Stelle des Blocks `to` */
  move: (from: number, to: number) => void;
  /** Ziehen beginnt am Block mit dieser ID; endet mit `ablegen` (Ziel null = abgebrochen) */
  aufnehmen: (id: string) => void;
  ablegen: (id: string, ziel: string | null) => void;
  /** Satz für Screenreader nach dem Verschieben */
  ansage: string;
  /** Griffe je Block, damit der Fokus nach dem Verschieben am Griff bleibt */
  griffe: RefObject<Map<string, HTMLElement>>;
}

export function useSortableList<T>({
  items,
  keyOf,
  setItems,
  continuesBlock,
  verschieben = moveBlock,
  ansageNach,
  einheiten,
}: {
  items: T[];
  keyOf: (item: T) => string | number;
  setItems: (update: (prev: T[]) => T[]) => void;
  /** Element i gehört zum Block davor; ohne Regel steht jedes Element für sich */
  continuesBlock?: (items: T[], index: number) => boolean;
  /** Eigene Regel fürs Verschieben (Gruppen, #2259); dieselbe Liste zurück, wenn es nicht geht */
  verschieben?: (items: T[], blocks: ListBlock[], from: number, to: number) => T[];
  /** Eigener Satz nach dem Verschieben; `moved` ist das erste Element des verschobenen Blocks, `length` seine Länge */
  ansageNach?: (next: T[], moved: T, length: number) => string;
  /** Größere Einheiten, die beim Ziehen am ersten Block als Ganzes wandern (Gruppe mit Überschrift, #2259) */
  einheiten?: (items: T[], blocks: ListBlock[]) => ListBlock[];
}): SortableList {
  const [ansage, setAnsage] = useState("");
  const griffe = useRef(new Map<string, HTMLElement>());
  const blocksOf = (list: T[]) => listBlocks(list.length, (i) => continuesBlock?.(list, i) ?? false);
  const mitId = (list: ListBlock[]) => list.map((b, index) => ({ ...b, index, id: String(keyOf(items[b.start]!)) }));
  const blocks = mitId(blocksOf(items));
  // ID des Blocks, dessen Einheit gerade als Ganzes gezogen wird
  const [ganz, setGanz] = useState<string | null>(null);
  const einheitsBlocks = ganz && einheiten ? mitId(einheiten(items, blocksOf(items))) : null;
  const move = (from: number, to: number) => {
    const next = verschieben(items, blocksOf(items), from, to);
    if (next === items) return;
    setItems(() => next);
    const block = blocks[from]!;
    // Beim Umsortieren hängt React Zeilen im DOM um; ein Griff, der dabei den Fokus hatte, verlöre ihn
    const griff = griffe.current.get(block.id);
    if (griff && griff === document.activeElement) requestAnimationFrame(() => griffe.current.get(block.id)?.focus({ preventScroll: true }));
    const start = next.indexOf(items[block.start]!) + 1;
    const end = start + block.length - 1;
    // Derselbe Satz zweimal: mit Punkt, sonst liest der Screenreader die unveränderte Meldung nicht noch einmal
    const satz = ansageNach
      ? ansageNach(next, items[block.start]!, block.length)
      : block.length > 1
        ? `Verschoben, jetzt Position ${start} bis ${end} von ${next.length}`
        : `Verschoben, jetzt Position ${start} von ${next.length}`;
    setAnsage((alt) => (alt === satz ? `${satz}.` : satz));
  };
  const aufnehmen = (id: string) => {
    if (!einheiten) return;
    const einheit = mitId(einheiten(items, blocksOf(items))).find((e) => e.id === id);
    if (einheit && einheit.length > blocks.find((b) => b.id === id)!.length) setGanz(id);
  };
  // Eine Einheit beginnt mit einem Block derselben ID; verschoben wird nach den Blöcken
  const ablegen = (id: string, ziel: string | null) => {
    setGanz(null);
    if (ziel === null || ziel === id) return;
    move(
      blocks.findIndex((b) => b.id === id),
      blocks.findIndex((b) => b.id === ziel),
    );
  };
  return { blocks: einheitsBlocks ?? blocks, move, aufnehmen, ablegen, ansage, griffe };
}

const ANSAGEN: Announcements = {
  onDragStart: () => "Position aufgenommen",
  onDragOver: () => undefined,
  onDragEnd: ({ over }) => (over ? "Position abgelegt" : "Verschieben abgebrochen"),
  onDragCancel: () => "Verschieben abgebrochen",
};

/** Rahmen um die Blöcke einer Liste, mit der Ansage nach dem Verschieben */
export function SortableList({ list, children }: { list: SortableList; children: ReactNode }) {
  // Erst ab 4 px Weg ist es Ziehen, sonst ein Klick, der das Menü am Griff öffnet; danach schluckt dnd-kit den Klick
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const ids = list.blocks.map((b) => b.id);
  // Die Live-Region von dnd-kit gehört nicht in den Editor, dort stünde sie neben dessen eigenen Statusmeldungen; erst
  // nach dem Einhängen an body, sonst wiche das HTML des Clients von dem des Servers ab
  const [body, setBody] = useState<HTMLElement>();
  useEffect(() => setBody(document.body), []);
  const onDragEnd = ({ active, over }: DragEndEvent) => list.ablegen(String(active.id), over ? String(over.id) : null);
  // Wird eine Gruppe beim Aufnehmen zu einem Block, ändern sich die Maße der Blöcke; dnd-kit misst deshalb laufend
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      onDragStart={({ active }) => list.aufnehmen(String(active.id))}
      onDragEnd={onDragEnd}
      onDragCancel={({ active }) => list.ablegen(String(active.id), null)}
      accessibility={{ announcements: ANSAGEN, screenReaderInstructions: { draggable: "" }, container: body }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
      {/* aria-live ohne role="status": eine Meldung, keine Statuszeile des Editors */}
      <p className="visually-hidden" aria-live="polite">
        {list.ansage}
      </p>
    </DndContext>
  );
}

/** Was der Griff eines Blocks braucht: Knopf mit `ref` und `onPointerDown` */
export type Griff = { ref: (node: HTMLElement | null) => void; onPointerDown?: PointerEventHandler };

/** Ein Block, der sich ziehen lässt; `children` bekommt den Griff für den Knopf in seiner ersten Zeile */
export function SortableBlock({
  list,
  block,
  className,
  children,
}: {
  list: SortableList;
  block: SortableListBlock;
  /** Weitere Klasse am Block, etwa seine Lage in einer Gruppe */
  className?: string;
  children: (griff: Griff) => ReactNode;
}) {
  const { id } = block;
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } = useSortable({ id });
  const griffRef = (node: HTMLElement | null) => {
    setActivatorNodeRef(node);
    if (node) list.griffe.current.set(id, node);
    else list.griffe.current.delete(id);
  };
  // Nur senkrecht: Positionen wandern in der Liste, nicht zur Seite
  const style: CSSProperties = {
    transform: transform ? `translate3d(0, ${Math.round(transform.y)}px, 0)` : undefined,
    transition,
  };
  return (
    <div ref={setNodeRef} style={style} className={["sortable-block", isDragging && "dragging", className].filter(Boolean).join(" ")}>
      {children({ ref: griffRef, onPointerDown: listeners?.onPointerDown as PointerEventHandler | undefined })}
    </div>
  );
}
