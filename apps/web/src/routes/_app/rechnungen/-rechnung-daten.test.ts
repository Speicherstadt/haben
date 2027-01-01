import type { InvoiceListStatus } from "@haben/core";
import { describe, expect, it } from "vitest";
import { beimKunden, markierbar, naechsterSchritt } from "./-rechnung-daten.ts";

// #2113: genau ein Knopf der festgeschriebenen Rechnung ist die Hauptaktion, bei Erledigtem keiner
describe("Nächster Schritt einer festgeschriebenen Rechnung", () => {
  const schritt = (listStatus: InvoiceListStatus, beimKunden: boolean, mahnwesen = true) => naechsterSchritt({ listStatus, beimKunden, mahnwesen });

  it("senden, solange eine offene Rechnung, ein Storno oder eine Korrektur nicht per E-Mail ging", () => {
    for (const status of ["offen", "teilbezahlt", "storno", "korrektur"] as const) expect(schritt(status, false), status).toBe("senden");
    for (const status of ["offen", "teilbezahlt", "storno", "korrektur"] as const) expect(schritt(status, true), status).toBeNull();
  });

  it("mahnen, sobald die Rechnung überfällig ist und das Mahnwesen eingeschaltet, auch ohne Versand per E-Mail", () => {
    expect(schritt("ueberfaellig", true)).toBe("mahnen");
    expect(schritt("ueberfaellig", false)).toBe("mahnen");
    expect(schritt("ueberfaellig", true, false)).toBeNull();
    expect(schritt("ueberfaellig", false, false)).toBe("senden");
  });

  it("keiner bei bezahlten, ausgebuchten und stornierten Rechnungen", () => {
    for (const status of ["bezahlt", "ausgebucht", "storniert"] as const) {
      expect(schritt(status, false), status).toBeNull();
      expect(schritt(status, true), status).toBeNull();
    }
    expect(naechsterSchritt({ listStatus: null, beimKunden: false, mahnwesen: true })).toBeNull();
  });

  it("beim Kunden: per E-Mail versendet, von Hand markiert, beim Umzug übernommen oder aus einem anderen Programm, nicht nach einem fehlgeschlagenen Versand", () => {
    const rechnung = { lexofficeVoucherId: null, externalSource: null };
    const mail = (kind: string, ok: boolean) => ({ kind, ok });
    const fall = (invoice: object, mails: object[] = [], manualDispatch: object | null = null) =>
      beimKunden({ invoice, mails, manualDispatch } as unknown as Parameters<typeof beimKunden>[0]);
    expect(fall(rechnung)).toBe(false);
    expect(fall(rechnung, [mail("rechnung", false), mail("mahnung", true)])).toBe(false);
    expect(fall(rechnung, [mail("rechnung", true)])).toBe(true);
    expect(fall(rechnung, [], { sentOn: "2026-12-28", channel: "post", note: null })).toBe(true);
    expect(fall({ ...rechnung, lexofficeVoucherId: "8f6f1c1e-0000-4000-8000-000000000001" })).toBe(true);
    expect(fall({ ...rechnung, externalSource: "fremdsystem" })).toBe(true);
    expect(fall({ ...rechnung, externalSource: "api" })).toBe(false);
  });
});

// #4555: Ob sich die Rechnung von Hand markieren lässt, ist eine andere Frage als die nach dem nächsten Schritt
describe("Als versendet markieren anbieten", () => {
  const rechnung = { kind: "rechnung", lexofficeVoucherId: null, externalSource: null };
  const fall = (invoice: object, mails: object[] = [], manualDispatch: object | null = null) =>
    markierbar({ invoice, mails, manualDispatch } as unknown as Parameters<typeof markierbar>[0]);

  it("bei einer eigenen Rechnung und bei einer aus einem Fremdsystem, auch einer erhaltenen Gutschrift", () => {
    expect(fall(rechnung)).toBe(true);
    expect(fall({ ...rechnung, externalSource: "fremdsystem" })).toBe(true);
    expect(fall({ ...rechnung, externalSource: "fremdsystem", documentType: "gutschrift" })).toBe(true);
    expect(fall(rechnung, [{ kind: "rechnung", ok: false }])).toBe(true);
  });

  it("nicht nach dem Versand per E-Mail oder der Markierung, nicht beim Umzug übernommen, nicht bei Storno und Korrektur", () => {
    const fremd = { ...rechnung, externalSource: "fremdsystem" };
    expect(fall(fremd, [{ kind: "rechnung", ok: true }])).toBe(false);
    expect(fall(fremd, [], { sentOn: "2026-12-28", channel: "post", note: null })).toBe(false);
    expect(fall({ ...rechnung, lexofficeVoucherId: "8f6f1c1e-0000-4000-8000-000000000001" })).toBe(false);
    expect(fall({ ...fremd, kind: "storno" })).toBe(false);
    expect(fall({ ...fremd, kind: "korrektur" })).toBe(false);
  });
});
