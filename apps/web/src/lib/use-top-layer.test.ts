import { describe, expect, it } from "vitest";
import { scrollAncestors } from "./use-top-layer.ts";

interface FakeNode {
  name: string;
  overflowX: string;
  overflowY: string;
  parentElement: Element | null;
}

function chain(...nodes: Array<{ name: string; overflowX?: string; overflowY?: string }>): Element[] {
  const built: FakeNode[] = [];
  for (let i = nodes.length - 1; i >= 0; i--) {
    const spec = nodes[i]!;
    const node: FakeNode = {
      name: spec.name,
      overflowX: spec.overflowX ?? "visible",
      overflowY: spec.overflowY ?? "visible",
      parentElement: (built[0] as unknown as Element | undefined) ?? null,
    };
    built.unshift(node);
  }
  return built as unknown as Element[];
}

const styleOf = (node: Element) => node as unknown as { overflowX: string; overflowY: string };

describe("scrollAncestors", () => {
  it("liefert nur Vorfahren mit overflow auto oder scroll, nicht das Fenster (body, html)", () => {
    const [control, , form, , body, html] = chain(
      { name: "control" },
      { name: "field", overflowX: "hidden", overflowY: "hidden" },
      { name: "form", overflowX: "auto", overflowY: "auto" },
      { name: "dialog", overflowX: "clip", overflowY: "clip" },
      { name: "body", overflowX: "auto", overflowY: "auto" },
      { name: "html", overflowX: "scroll", overflowY: "scroll" },
    );
    expect(scrollAncestors(control!, styleOf, [body!, html!])).toEqual([form]);
  });

  it("liefert eine leere Liste, wenn das Feld direkt auf der Seite ohne rollenden Vorfahren liegt", () => {
    const [control, , , body, html] = chain(
      { name: "control" },
      { name: "field" },
      { name: "main", overflowX: "clip" },
      { name: "body", overflowY: "auto" },
      { name: "html", overflowY: "scroll" },
    );
    expect(scrollAncestors(control!, styleOf, [body!, html!])).toEqual([]);
  });

  it("findet mehrere verschachtelte rollende Vorfahren (waagerecht und senkrecht)", () => {
    const [control, tableScroll, paneBody, body, html] = chain(
      { name: "control" },
      { name: "table-scroll", overflowX: "auto" },
      { name: "pane-body", overflowY: "scroll" },
      { name: "body" },
      { name: "html" },
    );
    expect(scrollAncestors(control!, styleOf, [body!, html!])).toEqual([tableScroll, paneBody]);
  });
});
