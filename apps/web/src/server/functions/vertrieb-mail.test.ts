import { beforeEach, describe, expect, it, vi } from "vitest";

// createServerFn liefert hier den Handler selbst
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const kette = { middleware: () => kette, validator: () => kette, handler: (fn: unknown) => fn };
    return kette;
  },
}));
vi.mock("../middleware.ts", () => ({ authMiddleware: {}, readMiddleware: {}, verkaufMiddleware: {}, verkaufLesenMiddleware: {} }));
const send = vi.fn(async () => ({}));
const sendReminder = vi.fn(async () => ({}));
vi.mock("../errors.ts", () => ({ UserError: class extends Error {} }));
vi.mock("../modules/rechnungen/index.ts", async () => ({
  sendInvoiceMail: send,
  sendDunningMail: send,
  sendQuoteMail: send,
  sendOffeneRechnungenMail: send,
  sendQuoteReminderMail: sendReminder,
  sendRatenzahlungMail: send,
  sendBestaetigungMail: send,
  invoiceMailDraft: send,
  quoteMailDraft: send,
  dunningMailDraft: send,
  offeneRechnungenMailDraft: send,
  ratenzahlungMailDraft: send,
  bestaetigungMailDraft: send,
  scheduleDraft: send,
  planMail: send,
  cancelScheduledMail: send,
  dismissUndelivered: send,
  invoiceMailSchema: (await import("zod")).z.any(),
  outgoingMailSchema: (await import("zod")).z.any(),
  uebersichtMailSchema: (await import("zod")).z.any(),
  bestaetigungMailSchema: (await import("zod")).z.any(),
  manualDispatchSchema: (await import("zod")).z.any(),
}));
const mail = await import("../functions/invoice-mail.ts");
const call = (fn: unknown, data: unknown, role = "vertrieb") =>
  Promise.resolve().then(() => (fn as (a: unknown) => unknown)({ data, context: { user: { id: "u", role, name: "V" } } }));

describe("Belegversand durch „vertrieb“ (#607)", () => {
  beforeEach(() => vi.clearAllMocks());
  it.each(["rechnung", "mahnung", "uebersicht", "ratenzahlung", "auftragsbestaetigung", "abrufbestaetigung"])("„vertrieb“ versendet keine %s", async (kind) => {
    await expect(call(mail.sendDocumentMail, { kind, id: "x", mail: {} })).rejects.toThrow("versendet der Inhaber");
    await expect(call(mail.getMailDraft, { kind, id: "x" })).rejects.toThrow("versendet der Inhaber");
    expect(send).not.toHaveBeenCalled();
  });

  it("„vertrieb“ plant den Versand von Angeboten, nicht von Rechnungen (#4062)", async () => {
    const rechnung = { kind: "rechnung", id: "x", mail: {}, date: "2026-05-12", hour: 8 };
    for (const fn of [mail.planDocumentMail, mail.cancelPlannedMail, mail.getScheduleDraft])
      await expect(call(fn, rechnung)).rejects.toThrow("versendet der Inhaber");
    expect(send).not.toHaveBeenCalled();
    for (const fn of [mail.planDocumentMail, mail.cancelPlannedMail, mail.getScheduleDraft]) await call(fn, { ...rechnung, kind: "angebot" });
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("„vertrieb“ hakt Hinweise auf unzustellbare Angebote ab, nicht auf Rechnungen (#4222)", async () => {
    const bounceIds = ["b"];
    for (const kind of ["rechnung", "auftragsbestaetigung"])
      await expect(call(mail.dismissUndeliveredMail, { kind, id: "x", bounceIds })).rejects.toThrow("versendet der Inhaber");
    expect(send).not.toHaveBeenCalled();
    await call(mail.dismissUndeliveredMail, { kind: "angebot", id: "x", bounceIds });
    // Am Angebot steht auch der Hinweis zur Auftragsbestätigung auf Abruf, den hakt nur der Inhaber ab (#4386)
    expect(send).toHaveBeenLastCalledWith("u", { kind: "angebot", id: "x" }, bounceIds, { ohneBestaetigungen: true });
    await call(mail.dismissUndeliveredMail, { kind: "angebot", id: "x", bounceIds }, "inhaber");
    expect(send).toHaveBeenLastCalledWith("u", { kind: "angebot", id: "x" }, bounceIds, { ohneBestaetigungen: false });
  });

  it.each([
    ["angebot", send],
    ["nachfassen", sendReminder],
  ])("„vertrieb“ versendet %s, mit der Vorlage dieser Art (#4052)", async (kind, versand) => {
    await call(mail.getMailDraft, { kind, id: "x" });
    expect(send).toHaveBeenLastCalledWith("x", "V", kind);
    await call(mail.sendDocumentMail, { kind, id: "x", mail: {} });
    expect(versand.mock.lastCall?.slice(0, 3)).toEqual(["u", "x", {}]);
  });
});
