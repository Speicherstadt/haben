import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { InvoiceEditorProps } from "./invoice-editor-types.ts";

// Zustand und Kopf des Editors ohne Router und Server-Funktionen
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ invalidate: async () => {} }),
  Link: ({ children }: { children: string }) => createElement("a", null, children),
}));
vi.mock("./PreviewButton.tsx", () => ({ PreviewButton: () => null }));
vi.mock("./MoreActionsMenu.tsx", () => ({ MoreActionsMenu: () => null }));
vi.mock("./InvoiceEditorActions.tsx", () => ({ entwurfMenue: () => [] }));

import { InvoiceEditorHead } from "./InvoiceEditorHead.tsx";
import { useInvoiceEditorState } from "./use-invoice-editor-state.ts";

type HeadProps = Parameters<typeof InvoiceEditorHead>[0];

const initial = { variant: "schluss", issueDate: "2026-10-05", paymentTermDays: 14, format: "zugferd", note: "", lines: [], deducts: ["abschlag"] };
const kontext = { contacts: [], articles: [], company: {}, companySkonto: [], planTemplates: [] };
const meldung = "Abschlagsrechnung 2026-001 ist inzwischen berichtigt";

type Entwurf = Partial<InvoiceEditorProps["entwurf"]>;

function Kopf({ entwurf }: { entwurf: Entwurf }) {
  const state = useInvoiceEditorState({ kind: "rechnung", initial, kontext, entwurf } as unknown as InvoiceEditorProps);
  const editor = { ...state, letterIssues: [], sellerIssues: [], title: "Schlussrechnung", nextNumber: "2026-002" };
  return createElement(InvoiceEditorHead, { editor, preview: {}, onCopy: null } as unknown as HeadProps);
}

function kopf(entwurf: Entwurf) {
  const html = renderToStaticMarkup(createElement(Kopf, { entwurf }));
  return { speichernGesperrt: /<button[^>]*disabled=""[^>]*>Speichern</.test(html), html };
}

describe("Kopf eines gespeicherten Entwurfs", () => {
  it("lässt nach einer Korrektur der Abschlagsrechnung gleich speichern und nennt den Grund (#3861)", () => {
    const { speichernGesperrt, html } = kopf({ id: "schluss", version: "1", issues: [meldung], abzugVeraltet: true });
    expect(speichernGesperrt).toBe(false);
    expect(html).toContain(meldung);
  });

  it("sperrt „Speichern“ ohne Änderung", () => {
    const { speichernGesperrt, html } = kopf({ id: "schluss", version: "1", issues: [], abzugVeraltet: false });
    expect(html).toContain(">Speichern<");
    expect(speichernGesperrt).toBe(true);
  });
});
