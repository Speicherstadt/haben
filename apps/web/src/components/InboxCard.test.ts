import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../server/functions/inbox.ts", () => ({ fetchInboxNow: vi.fn(), getInboxLog: vi.fn(), removeInbox: vi.fn(), saveInbox: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({ Link: "a", useRouter: () => ({}), useRouterState: () => undefined }));

const { InboxCard } = await import("./InboxCard.tsx");

type Data = Parameters<typeof InboxCard>[0]["data"];

const settings: NonNullable<Data["settings"]> = {
  managed: false,
  fixedFolder: false,
  transport: "imap",
  host: "imap.example.com",
  port: 993,
  secure: true,
  username: "belege@mustermann.example",
  folder: "INBOX",
  outboundFolder: null,
  allowedSenders: [],
  afterFetch: "seen",
  archiveFolder: null,
  enabled: true,
  lastRunAt: new Date("2026-12-28T09:12:03Z"),
  lastRejected: 1,
  lastWithoutReceipt: 3,
  lastError: null,
};
const data: Data = { settings, log: { mails: [], hasMore: false, total: 0 }, presets: {} as Data["presets"], graphBereit: false };

describe("Belege per E-Mail in den Einstellungen (#4424)", () => {
  it("nennt nach dem letzten Abruf beide Zahlen der ungelesen gelassenen Mails", () => {
    const html = renderToStaticMarkup(createElement(InboxCard, { data, skipped: false }));
    expect(html).toContain("1 Mail nicht freigegebener Absender ungelesen gelassen.");
    expect(html).toContain("3 Mails ohne möglichen Beleg ungelesen gelassen.");
  });
});
