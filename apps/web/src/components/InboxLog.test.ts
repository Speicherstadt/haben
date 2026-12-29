import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InboxLogMail } from "../server/modules/belege/index.ts";

/** Hooks ohne Renderer: Zustand je Aufrufstelle; ein Effekt läuft nach dem Rendern, wenn sich seine Abhängigkeiten geändert haben */
const hooks = vi.hoisted(() => ({ cells: [] as unknown[], index: 0, effects: [] as (() => void)[] }));
const load = vi.hoisted(() => vi.fn());

vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (start: unknown) => {
    const cell = hooks.index++;
    if (!(cell in hooks.cells)) hooks.cells[cell] = start;
    const set = (next: unknown) => {
      hooks.cells[cell] = typeof next === "function" ? (next as (before: unknown) => unknown)(hooks.cells[cell]) : next;
    };
    return [hooks.cells[cell], set];
  },
  useRef: (start: unknown) => {
    const cell = hooks.index++;
    hooks.cells[cell] ??= { current: start };
    return hooks.cells[cell];
  },
  useEffect: (effect: () => void, deps?: unknown[]) => {
    const cell = hooks.index++;
    const before = hooks.cells[cell] as unknown[] | undefined;
    if (before && deps?.every((dep, i) => Object.is(dep, before[i]))) return;
    hooks.cells[cell] = deps;
    hooks.effects.push(effect);
  },
}));
// Braucht ein Dokument; den Fokus prüft der E2E-Test
vi.mock("../lib/use-fokus-nach-sperre.ts", () => ({ useFokusNachSperre: () => undefined }));
vi.mock("../server/functions/inbox.ts", () => ({ getInboxLog: load }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({ Link: "a", useRouter: () => ({}), useRouterState: () => undefined }));

const { InboxLog } = await import("./InboxLog.tsx");

type Log = Parameters<typeof InboxLog>[0]["log"];
type Props = { children?: ReactNode; mail?: InboxLogMail; onClick?: () => void };

const mail = (subject: string, skipped: string[] = []): InboxLogMail => ({
  id: subject,
  messageId: `<${subject}@lieferant.example>`,
  direction: "eingang",
  sender: "rechnung@lieferant.example",
  subject,
  receivedAt: null,
  documentIds: [],
  duplicates: 0,
  skipped,
  createdAt: new Date("2026-12-28T09:12:03Z"),
});

const elements = (node: ReactNode): ReactElement<Props>[] => {
  if (Array.isArray(node)) return node.flatMap(elements);
  return isValidElement<Props>(node) ? [node, ...elements(node.props.children)] : [];
};
/** Rendert, bis kein Effekt mehr ansteht */
const render = (props: { log: Log; skipped: boolean }) => {
  for (;;) {
    hooks.index = 0;
    const tree = elements(InboxLog(props));
    const effects = hooks.effects.splice(0);
    if (effects.length === 0) return tree;
    for (const effect of effects) effect();
  }
};
const subjects = (tree: ReactElement<Props>[]) => tree.flatMap(({ props }) => (props.mail ? [props.mail.subject] : []));

describe("Abgerufene Mails nachladen (#4424)", () => {
  beforeEach(() => {
    hooks.cells.length = 0;
    load.mockReset();
  });

  it("hängt mit „Mehr anzeigen“ die nächste Seite an", async () => {
    load.mockResolvedValue({ mails: [mail("Alt")], hasMore: false, total: 2 });
    const props = { log: { mails: [mail("Neu")], hasMore: true, total: 2 }, skipped: false };
    render(props).find(({ type }) => type === "button")!.props.onClick!();
    await vi.waitFor(() => expect(subjects(render(props))).toEqual(["Neu", "Alt"]));
    expect(load).toHaveBeenCalledWith({ data: { skipped: false, before: "Neu" } });
  });

  it("verwirft eine nachgeladene Seite, wenn inzwischen der Filter gewechselt hat", async () => {
    let answer!: (page: Log) => void;
    load.mockReturnValue(new Promise<Log>((resolve) => (answer = resolve)));
    render({ log: { mails: [mail("Gut 1")], hasMore: true, total: 3 }, skipped: false }).find(({ type }) => type === "button")!.props.onClick!();

    const filtered = { log: { mails: [mail("Kaputt", ["Rechnung.pdf: Die Datei ist leer."])], hasMore: false, total: 1 }, skipped: true };
    expect(subjects(render(filtered))).toEqual(["Kaputt"]);
    answer({ mails: [mail("Gut 2"), mail("Kaputt", ["Rechnung.pdf: Die Datei ist leer."])], hasMore: false, total: 3 });
    await new Promise((done) => setTimeout(done, 0));

    expect(subjects(render(filtered))).toEqual(["Kaputt"]);
  });
});
