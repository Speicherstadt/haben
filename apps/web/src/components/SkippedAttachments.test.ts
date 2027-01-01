import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { OpenSkippedMail } from "../server/modules/belege/index.ts";

vi.mock("../server/functions/inbox.ts", () => ({ dismissSkippedAttachments: () => undefined }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({ Link: "a", useRouter: () => ({ invalidate: () => undefined }) }));

const { SkippedAttachments } = await import("./SkippedAttachments.tsx");

const mail = (overrides: Partial<OpenSkippedMail> = {}): OpenSkippedMail => ({
  id: "m1",
  sender: "Funknetz <rechnung@funknetz.example>",
  subject: "Ihre Rechnung",
  direction: "eingang",
  skipped: ["Rechnung.pdf: Die Datei ist leer."],
  createdAt: new Date("2026-12-28T09:12:03Z"),
  ...overrides,
});
const html = (mails: OpenSkippedMail[], total = mails.length) => renderToStaticMarkup(createElement(SkippedAttachments, { mails, total }));

describe("Nicht übernommene Anhänge auf der Belegseite (#4424)", () => {
  it("zeigt ohne übersprungene Anhänge nichts", () => {
    expect(html([])).toBe("");
  });

  it("nennt Absender, Betreff, Datei und jeden Grund, auch ohne Betreff und Absender", () => {
    const text = html([
      mail({ skipped: ["a.pdf: Die Datei ist leer.", "b.pdf: größer als 20 MB."] }),
      mail({ id: "m2", sender: "", subject: "", direction: "ausgang" }),
    ]);
    for (const part of ["Ihre Rechnung", "Funknetz &lt;rechnung@funknetz.example&gt;", "a.pdf: Die Datei ist leer.", "b.pdf: größer als 20 MB."])
      expect(text).toContain(part);
    expect(text).toContain("(ohne Betreff)");
    expect(text).toContain("von unbekannt");
    expect(text).toContain("Ordner für Ausgangsrechnungen");
  });

  it("bietet erst ab zwei Mails an, alle abzuhaken, und nennt eine Grenze", () => {
    expect(html([mail()])).not.toContain("Alle abhaken");
    expect(html([mail(), mail({ id: "m2" })])).toContain("Alle abhaken");
    const limited = html([mail(), mail({ id: "m2" })], 700);
    expect(limited).toContain("700 Mails");
    expect(limited).toContain("Die neuesten 2 abhaken");
  });
});
