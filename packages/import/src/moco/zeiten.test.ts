import { describe, expect, it } from "vitest";
import type { MocoActivity, MocoProject } from "./types.ts";
import { isMocoActivityBilled, mapMocoActivity } from "./zeiten.ts";

// Felder wie in der API-Doku (activities, projects); Namen und Sätze erfunden
const projekt: MocoProject = { id: 944587499, name: "Website Relaunch", currency: "EUR", fixed_price: false };
const projekte = new Map([["944587499", projekt]]);
const zeit = (fields: Partial<MocoActivity> = {}): MocoActivity => ({
  id: 982237015,
  date: "2026-10-14",
  seconds: 4500,
  worked_seconds: 4500,
  description: "Startseite abgestimmt",
  billed: false,
  billable: true,
  invoice_id: null,
  project: { id: 944587499, name: "Website Relaunch" },
  task: { id: 658636, name: "Konzept" },
  customer: { id: 760253684, name: "Muster GmbH" },
  user: { id: 933590696, firstname: "Anna", lastname: "Muster" },
  hourly_rate: 95.5,
  timer_started_at: null,
  ...fields,
});

describe("mapMocoActivity", () => {
  it("bildet eine offene Zeit mit Mitarbeiter, Leistung und Beschreibung als Tätigkeit ab, Satz aus MOCO", () => {
    expect(mapMocoActivity(zeit(), projekte)).toEqual({
      ok: true,
      time: {
        timeId: "982237015",
        customerId: "760253684",
        workedOn: "2026-10-14",
        minutes: 75,
        billableMinutes: null,
        nonBillable: false,
        description: "Anna Muster: Konzept – Startseite abgestimmt",
        project: "Website Relaunch",
        hourlyRateCents: 9550,
      },
    });
  });

  it("nimmt die abrechenbare Dauer getrennt, wenn sie von der gearbeiteten abweicht", () => {
    const r = mapMocoActivity(zeit({ seconds: 3600, worked_seconds: 5400 }), projekte);
    expect(r.ok && [r.time.minutes, r.time.billableMinutes]).toEqual([90, 60]);
  });

  it("ohne gearbeitete Dauer gilt die abrechenbare", () => {
    const r = mapMocoActivity(zeit({ worked_seconds: null }), projekte);
    expect(r.ok && [r.time.minutes, r.time.billableMinutes]).toEqual([75, null]);
  });

  it("lässt Teile weg, die fehlen", () => {
    const r = mapMocoActivity(zeit({ user: null, task: null }), projekte);
    expect(r.ok && r.time.description).toBe("Startseite abgestimmt");
    const s = mapMocoActivity(zeit({ description: "" }), projekte);
    expect(s.ok && s.time.description).toBe("Anna Muster: Konzept");
  });

  it("ohne Satz in MOCO gilt der des Kunden in Haben", () => {
    const r = mapMocoActivity(zeit({ hourly_rate: 0 }), projekte);
    expect(r.ok && r.time.hourlyRateCents).toBeUndefined();
  });

  it.each([
    [{ date: "2026-02-30" }, "Kein Datum."],
    [{ seconds: 0 }, "Keine abrechenbare Dauer."],
    [{ seconds: 90_000 }, "Abrechenbare Dauer 1500 Minuten, Haben nimmt höchstens 24 Stunden je Eintrag."],
    [{ worked_seconds: 90_000 }, "Dauer 1500 Minuten, Haben nimmt höchstens 24 Stunden je Eintrag."],
    [{ timer_started_at: "2026-10-14T08:00:00Z" }, "Der Timer läuft noch; stoppe ihn in MOCO."],
  ])("lehnt %o ab", (fields, reason) => {
    expect(mapMocoActivity(zeit(fields), projekte)).toEqual({ ok: false, timeId: "982237015", customerId: "760253684", reason });
  });

  it("lehnt Festpreisprojekte und andere Währungen ab", () => {
    const fest = new Map([["944587499", { ...projekt, fixed_price: true }]]);
    expect(mapMocoActivity(zeit(), fest)).toMatchObject({ ok: false, reason: "Festpreisprojekt: MOCO rechnet es über das Budget ab, nicht nach Stunden." });
    const chf = new Map([["944587499", { ...projekt, currency: "CHF" }]]);
    expect(mapMocoActivity(zeit(), chf)).toMatchObject({ ok: false, reason: "Projekt in CHF: Haben rechnet Zeiten nur in Euro ab." });
  });

  it("lehnt eine Zeit ab, deren Projekt MOCO nicht geliefert hat; ohne Projekt geht sie durch", () => {
    expect(mapMocoActivity(zeit(), new Map())).toMatchObject({ ok: false, reason: expect.stringContaining("Projekt in MOCO nicht gefunden") });
    expect(mapMocoActivity(zeit({ project: null }), new Map())).toMatchObject({ ok: true });
  });

  it("nennt den Kunden auch bei Fehlern, ohne Kunde null", () => {
    expect(mapMocoActivity(zeit({ customer: null, seconds: 0 }), projekte)).toMatchObject({ ok: false, customerId: null });
  });
});

describe("isMocoActivityBilled", () => {
  it("zählt eine Zeit mit billed oder an einer Rechnung als abgerechnet", () => {
    expect(isMocoActivityBilled(zeit())).toBe(false);
    expect(isMocoActivityBilled(zeit({ billed: true }))).toBe(true);
    expect(isMocoActivityBilled(zeit({ invoice_id: 7001 }))).toBe(true);
  });
});
