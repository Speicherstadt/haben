import { describe, expect, it, vi } from "vitest";

// bestaetigungFuer liest nichts aus der Datenbank; die Module daneben brauchen sie nur für mitHinweisen
vi.mock("../../db/index.ts", () => ({}));
vi.mock("../lohn/index.ts", () => ({}));
vi.mock("../stammdaten/index.ts", () => ({}));
vi.mock("./accounts.ts", () => ({}));
vi.mock("./allocation-reassignment.ts", () => ({}));
vi.mock("./learned-suggestions.ts", () => ({}));
vi.mock("./offene-posten.ts", () => ({}));
vi.mock("./transaction-list.ts", () => ({}));
vi.mock("./umsatzliste.ts", () => ({}));

import { bestaetigungFuer } from "./umsatzauswahl.ts";

/*
 * „Bestätigen“ in der Umsatzliste (#1440) bucht ohne Rückfrage. Eine Privatentnahme oder -einlage der GbR braucht den
 * Gesellschafter, den nur die Detailansicht abfragt (#639); dort gibt es also keinen Vorschlag zum Bestätigen.
 */

const zeile = { id: "tx-1", open: -50_00, amount: -50_00, type: null, bankReference: null, purpose: "Entnahme" };
const privat = { kind: "privat" as const, reasons: ["Gegenkonto ist ein Privatkonto"] };
const geschaeft = { purpose: "geschaeft" as const, provider: null };

describe("Bestätigen einer Privatbuchung je Rechtsform", () => {
  it("GbR: kein Vorschlag, der Gesellschafter fehlt", () => {
    expect(bestaetigungFuer(zeile, undefined, privat, undefined, "gbr", "SKR03", geschaeft)).toBeNull();
    expect(bestaetigungFuer(zeile, undefined, null, privat, "gbr", "SKR04", geschaeft)).toBeNull();
  });

  it("Einzelunternehmen: Privat bestätigen wie bisher", () => {
    expect(bestaetigungFuer(zeile, undefined, privat, undefined, "einzelunternehmen", "SKR03", geschaeft)).toMatchObject({
      input: { kind: "privat", transactionId: "tx-1", amount: -50_00 },
    });
  });

  it("GbR: andere einfache Arten bleiben bestätigbar", () => {
    const gebuehren = { kind: "gebuehren" as const, reasons: ["gelernt"] };
    expect(bestaetigungFuer(zeile, undefined, null, gebuehren, "gbr", "SKR03", geschaeft)).toMatchObject({ input: { kind: "gebuehren" } });
  });
});
