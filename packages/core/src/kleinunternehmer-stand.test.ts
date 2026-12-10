import { describe, expect, it } from "vitest";
import {
  abweichendeZeitraeume,
  letztesEinschalten,
  kleinunternehmerAm,
  kleinunternehmerImMonat,
  kleinunternehmerVerlauf,
  type KleinunternehmerStand,
  regelbesteuerungAbNach,
} from "./kleinunternehmer-stand.ts";

describe("Kleinunternehmer-Stand aus dem Protokoll (#276)", () => {
  const stand = {
    aenderungen: [
      { date: "2026-01-02", value: true },
      { date: "2026-10-15", value: false },
    ],
    aktuell: false,
  };

  it("liest den Stand am Ende eines Tages, vor dem ersten Eintrag den ersten bekannten", () => {
    expect(kleinunternehmerAm(stand, "2025-12-31")).toBe(true);
    expect(kleinunternehmerAm(stand, "2026-10-14")).toBe(true);
    expect(kleinunternehmerAm(stand, "2026-10-15")).toBe(false);
    expect(kleinunternehmerAm({ aenderungen: [], aktuell: true }, "2026-05-01")).toBe(true);
  });

  it("liest den Stand am Ende des Monats", () => {
    expect(kleinunternehmerImMonat(stand, "2026-09-03")).toBe(true);
    expect(kleinunternehmerImMonat(stand, "2026-10-01")).toBe(false);
    expect(kleinunternehmerImMonat(stand, "2026-02-10")).toBe(true);
  });
});

describe("Regelbesteuerung ab einem angegebenen Tag (#2772)", () => {
  const alle = (s: KleinunternehmerStand, tage: string[]) => tage.map((tag) => kleinunternehmerAm(s, tag));

  it("spät umgestellt: der Tag aus „Regelbesteuerung ab“ zählt, nicht der Zeitpunkt der Umstellung", () => {
    const s: KleinunternehmerStand = {
      aenderungen: [
        { date: "2025-03-01", value: true },
        { date: "2026-01-01", value: false, ab: true },
      ],
      aktuell: false,
    };
    expect(alle(s, ["2025-12-31", "2026-01-01", "2026-02-02"])).toEqual([true, false, false]);
    expect(kleinunternehmerImMonat(s, "2026-01-10")).toBe(false);
  });

  it("erst nach dem Wechsel eingerichtet: Trägt der erste Eintrag einen Tag, gilt davor der umgekehrte Stand", () => {
    const s: KleinunternehmerStand = { aenderungen: [{ date: "2026-01-01", value: false, ab: true }], aktuell: false };
    expect(alle(s, ["2025-12-31", "2026-01-01"])).toEqual([true, false]);
    expect(kleinunternehmerImMonat(s, "2025-12-01")).toBe(true);
    expect(kleinunternehmerImMonat(s, "2026-01-01")).toBe(false);
  });

  it("ohne Tag bleibt alles wie bisher, auch nach einem früheren Eintrag mit Tag", () => {
    const ohne: KleinunternehmerStand = {
      aenderungen: [
        { date: "2025-03-01", value: true },
        { date: "2026-02-03", value: false },
        { date: "2026-02-20", value: false },
      ],
      aktuell: false,
    };
    expect(alle(ohne, ["2025-01-01", "2026-02-02", "2026-02-03"])).toEqual([true, true, false]);
  });

  it("ein späterer Eintrag mit Tag berichtigt den Wechsel nach vorn und nach hinten", () => {
    const spaet = { date: "2025-03-01", value: true };
    const frueher: KleinunternehmerStand = {
      aenderungen: [spaet, { date: "2026-02-03", value: false }, { date: "2026-01-01", value: false, ab: true }],
      aktuell: false,
    };
    expect(alle(frueher, ["2025-12-31", "2026-01-01", "2026-02-02"])).toEqual([true, false, false]);
    const spaeter: KleinunternehmerStand = {
      aenderungen: [spaet, { date: "2026-01-01", value: false, ab: true }, { date: "2026-02-01", value: false, ab: true }],
      aktuell: false,
    };
    expect(alle(spaeter, ["2026-01-15", "2026-02-01"])).toEqual([true, false]);
  });

  it("ein wiederholter Eintrag mit demselben Tag ändert nichts, ein neuer Wechsel danach gilt weiter", () => {
    const s: KleinunternehmerStand = {
      aenderungen: [
        { date: "2025-03-01", value: true },
        { date: "2026-01-01", value: false, ab: true },
        { date: "2026-01-01", value: false, ab: true },
        { date: "2028-01-05", value: true },
      ],
      aktuell: true,
    };
    expect(alle(s, ["2025-12-31", "2026-06-01", "2028-01-04", "2028-01-05"])).toEqual([true, false, false, true]);
  });

  it("Verlauf als Abschnitte, der erste ohne Anfang", () => {
    const s: KleinunternehmerStand = {
      aenderungen: [
        { date: "2025-03-01", value: true },
        { date: "2026-01-01", value: false, ab: true },
      ],
      aktuell: false,
    };
    expect(kleinunternehmerVerlauf(s)).toEqual([
      { von: null, value: true },
      { von: "2026-01-01", value: false },
    ]);
    expect(kleinunternehmerVerlauf({ aenderungen: [], aktuell: false })).toEqual([{ von: null, value: false }]);
  });
});

describe("Zeiträume, deren Stand sich ändert (#2772)", () => {
  const bisher: KleinunternehmerStand = { aenderungen: [{ date: "2025-03-01", value: true }], aktuell: true };

  it("Umstellung mit einem früheren Tag: ab diesem Tag", () => {
    const neu = { ...bisher, aenderungen: [...bisher.aenderungen, { date: "2026-01-01", value: false, ab: true }] };
    expect(abweichendeZeitraeume(bisher, neu)).toEqual([{ von: "2026-01-01", bis: null }]);
  });

  it("Berichtigung nach hinten: nur die Tage zwischen altem und neuem Tag", () => {
    const alt: KleinunternehmerStand = { aenderungen: [...bisher.aenderungen, { date: "2026-01-01", value: false, ab: true }], aktuell: false };
    const neu = { ...alt, aenderungen: [...alt.aenderungen, { date: "2026-02-01", value: false, ab: true }] };
    expect(abweichendeZeitraeume(alt, neu)).toEqual([{ von: "2026-01-01", bis: "2026-01-31" }]);
  });

  it("vorher Kleinunternehmer bei bisher immer Regelbesteuerung: alles vor dem Tag", () => {
    const alt: KleinunternehmerStand = { aenderungen: [{ date: "2024-05-01", value: false }], aktuell: false };
    const neu = { ...alt, aenderungen: [...alt.aenderungen, { date: "2026-01-01", value: false, ab: true }] };
    expect(abweichendeZeitraeume(alt, neu)).toEqual([{ von: null, bis: "2025-12-31" }]);
  });

  it("nichts geändert: keine Zeiträume", () => {
    expect(abweichendeZeitraeume(bisher, bisher)).toEqual([]);
  });
});

describe("Beginn des letzten Kleinunternehmer-Abschnitts (#2772)", () => {
  it("nach einer gespeicherten Regelbesteuerung der Tag des Einschaltens, sonst keiner", () => {
    const regelDavor: KleinunternehmerStand = {
      aenderungen: [
        { date: "2024-05-01", value: false },
        { date: "2025-03-01", value: true },
        { date: "2026-01-01", value: false, ab: true },
      ],
      aktuell: false,
    };
    expect(letztesEinschalten(regelDavor)).toBe("2025-03-01");
    expect(letztesEinschalten({ aenderungen: [{ date: "2025-03-01", value: true }], aktuell: true })).toBeNull();
    expect(letztesEinschalten({ aenderungen: [{ date: "2024-05-01", value: false }], aktuell: false })).toBeNull();
  });
});

describe("Regelbesteuerung ab nach dem Speichern (#2772)", () => {
  it("als Kleinunternehmer keiner, beim Ausschalten der angegebene oder keiner, sonst bleibt er", () => {
    const ku = { kleinunternehmer: true, regelbesteuerungAb: null };
    const regel = { kleinunternehmer: false, regelbesteuerungAb: "2026-01-01" };
    expect(regelbesteuerungAbNach(regel, { kleinunternehmer: true, regelbesteuerungAb: "2026-02-01" })).toBeNull();
    expect(regelbesteuerungAbNach(ku, { kleinunternehmer: false, regelbesteuerungAb: "2026-01-01" })).toBe("2026-01-01");
    expect(regelbesteuerungAbNach(ku, { kleinunternehmer: false })).toBeNull();
    expect(regelbesteuerungAbNach(regel, { kleinunternehmer: false })).toBe("2026-01-01");
    expect(regelbesteuerungAbNach(regel, { kleinunternehmer: false, regelbesteuerungAb: null })).toBe("2026-01-01");
    expect(regelbesteuerungAbNach(regel, { kleinunternehmer: false, regelbesteuerungAb: "2025-12-01" })).toBe("2025-12-01");
  });
});
