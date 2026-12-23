import type { Belegart } from "@haben/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DeliveryNotesCard } from "./DeliveryNotesCard.tsx";
import { InvoiceAttachments } from "./InvoiceAttachments.tsx";
import { ZusatzAnhaenge } from "./SendMailAttachments.tsx";

vi.mock("@tanstack/react-router", () => ({ Link: () => null, useNavigate: () => vi.fn(), useRouter: () => ({ invalidate: vi.fn() }) }));
vi.mock("@tanstack/react-start", async (original) => ({ ...(await original<typeof import("@tanstack/react-start")>()), useServerFn: () => vi.fn() }));

/* #3744: Die Karten der Detailseite nennen eine übernommene Gutschrift wie deren Überschrift. */
const KARTEN = [
  {
    name: "Anhänge",
    satz: (wort: string) => `Mit der ${wort} festgeschrieben.`,
    html: (art: Belegart) => renderToStaticMarkup(createElement(InvoiceAttachments, { art, ownerId: "1", attachments: [], editable: false, canAdd: true })),
  },
  {
    name: "Lieferscheine",
    satz: (wort: string) => `Ein neuer übernimmt die Positionen der ${wort} ohne Preise.`,
    html: (art: Belegart) => renderToStaticMarkup(createElement(DeliveryNotesCard, { notes: [], quelle: { invoiceId: "1", art }, canCreate: true })),
  },
  {
    name: "Anhänge der E-Mail",
    satz: (wort: string) => `dauerhaft an der ${wort} gespeichert`,
    html: (art: Belegart) =>
      renderToStaticMarkup(
        createElement(ZusatzAnhaenge, {
          art,
          anhaenge: [],
          gewaehlt: [],
          onGewaehlt: () => {},
          canAdd: true,
          pendingFiles: [],
          onAddFiles: () => {},
          onRemovePending: () => {},
          busy: false,
        }),
      ),
  },
];

describe("Karten der Detailseite nennen die Belegart (#3744)", () => {
  it.each(KARTEN)("$name", ({ satz, html }) => {
    expect(html("gutschrift")).toContain(satz("Gutschrift"));
    expect(html("gutschrift")).not.toMatch(/Rechnung/);
    for (const ohne of [null, undefined]) expect(html(ohne)).toContain(satz("Rechnung"));
  });
});
