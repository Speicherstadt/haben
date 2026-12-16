import { describe, expect, it } from "vitest";
import { fehlendeJahre, upcomingMissingYears } from "./jahressperre.ts";

describe("fehlendeJahre", () => {
  it("verlangt nur das laufende Jahr, auch im Dezember", () => {
    expect(fehlendeJahre(new Date("2026-11-15T12:00:00Z"), [])).toEqual([2026]);
    expect(fehlendeJahre(new Date("2026-12-15T12:00:00Z"), [2026])).toEqual([]);
    expect(fehlendeJahre(new Date("2027-01-02T12:00:00Z"), [2026])).toEqual([2027]);
  });
  it("Jahreswechsel nach deutscher Zeit, unabhängig von der Zeitzone des Prozesses", () => {
    // 31.12.2026 23:30 UTC ist in Deutschland schon 2027
    expect(fehlendeJahre(new Date("2026-12-31T23:30:00Z"), [2026])).toEqual([2027]);
    expect(fehlendeJahre(new Date("2026-12-31T22:30:00Z"), [2026])).toEqual([]);
  });
});

describe("upcomingMissingYears", () => {
  it("meldet ab Dezember das folgende Jahr, solange seine Werte fehlen", () => {
    expect(upcomingMissingYears(new Date("2026-11-15T12:00:00Z"), [2026])).toEqual([]);
    expect(upcomingMissingYears(new Date("2026-12-15T12:00:00Z"), [2026])).toEqual([2027]);
    expect(upcomingMissingYears(new Date("2026-12-15T12:00:00Z"), [2026, 2027])).toEqual([]);
    // Im Januar ist es das laufende Jahr; das verlangt fehlendeJahre
    expect(upcomingMissingYears(new Date("2027-01-02T12:00:00Z"), [2026])).toEqual([]);
  });
  it("Monatswechsel nach deutscher Zeit", () => {
    // 30.11.2026 23:30 UTC ist in Deutschland schon der 1. Dezember
    expect(upcomingMissingYears(new Date("2026-11-30T23:30:00Z"), [2026])).toEqual([2027]);
    expect(upcomingMissingYears(new Date("2026-11-30T22:30:00Z"), [2026])).toEqual([]);
  });
});
