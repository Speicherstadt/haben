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
    expect(text).toContain("Rechnung nicht zugestellt an a@kunde.example, b@kunde.example (gemeldet am 28.12.2026).");
    expect(text).toContain("Mahnung nicht zugestellt an a@kunde.example (gemeldet am 28.12.2026).");
    expect(text.match(/>Abhaken<\/button>/g)).toHaveLength(1);
  });

  it("zeigt der Steuerberatung den Hinweis ohne Knopf", () => {
    expect(html([mail()], true)).toContain("nicht zugestellt an a@kunde.example");
    expect(html([mail()], true)).not.toContain("<button");
  });

  it("zeigt ohne Bericht nichts", () => {
    expect(html([])).toBe("");
  });
});
