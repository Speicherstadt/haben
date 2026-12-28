import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { UndeliveredMail } from "../server/modules/rechnungen/index.ts";

vi.mock("../server/functions/invoice-mail.ts", () => ({ dismissUndeliveredMail: () => undefined }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ invalidate: () => undefined }) }));

const { UndeliveredMails } = await import("./UndeliveredMails.tsx");

const mail = (overrides: Partial<UndeliveredMail> = {}): UndeliveredMail => ({
  mailId: "m1",
  kind: "rechnung",
  recipients: ["a@kunde.example"],
  reportedAt: new Date("2026-12-28T09:12:03Z"),
  bounceIds: ["b1"],
  ...overrides,
});
const html = (mails: UndeliveredMail[], readOnly = false) =>
  renderToStaticMarkup(
    createElement(UndeliveredMails, {
      kind: "rechnung",
      id: "r",
      mails,
      titel: (m) => (m.kind === "mahnung" ? "Mahnung" : "Rechnung"),
      readOnly,
      onDismissed: () => {},
    }),
  );

describe("Unzustellbare Mails am Beleg (#4222)", () => {
  it("nennt je Mail die betroffenen Empfänger und den Tag", () => {
    const text = html([mail({ recipients: ["a@kunde.example", "b@kunde.example"] }), mail({ mailId: "m2", kind: "mahnung" })]);
    expect(text).toContain("<li>Rechnung nicht zugestellt an a@kunde.example, b@kunde.example (Zustellbericht vom 28.12.2026).");
    expect(text).toContain("<li>Mahnung nicht zugestellt an a@kunde.example (Zustellbericht vom 28.12.2026).");
    expect(text.match(/>Alle abhaken<\/button>/g)).toHaveLength(1);
  });

  it("nennt, wo man erneut sendet: die Mahnung in ihrer eigenen Karte, nicht über „Erneut senden“ der Rechnung", () => {
    expect(html([mail()])).toContain("Prüfe die Adresse und sende erneut.");
    expect(html([mail({ kind: "mahnung" })])).toContain('sende erneut unter <a href="#dunning-heading">Mahnungen</a>.');
    expect(html([mail({ kind: "ratenzahlung" })])).toContain('sende erneut unter <a href="#raten-heading">Ratenzahlung</a>.');
  });

  it("zeigt der Steuerberatung den Hinweis ohne Knopf und ohne Aufforderung", () => {
    expect(html([mail()], true)).toContain("nicht zugestellt an a@kunde.example");
    expect(html([mail()], true)).not.toContain("sende erneut");
    expect(html([mail()], true)).not.toContain("<button");
  });

  it("zeigt ohne Bericht nichts", () => {
    expect(html([])).toBe("");
  });
});
