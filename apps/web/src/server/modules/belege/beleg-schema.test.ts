import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://haben:***@localhost:5432/haben_unit";
  process.env.BETTER_AUTH_SECRET ??= "x".repeat(32);
  process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
  process.env.HABEN_ENCRYPTION_KEY ??= Buffer.alloc(32, 1).toString("base64");
});

import { gueltigesBezahltAm } from "./beleg-schema.ts";

// „Bezahlt am“ (#3625): gilt nur bei privat bezahlt und nie vor dem Belegdatum; sonst fällt es auf das Belegdatum zurück
describe("gueltigesBezahltAm (#3625)", () => {
  it("behält einen gültigen Tag bei privat bezahlt", () => {
    expect(gueltigesBezahltAm("privat", "2027-01-04", "2026-12-28")).toBe("2027-01-04");
    expect(gueltigesBezahltAm("privat", "2026-12-28", "2026-12-28")).toBe("2026-12-28");
  });

  it("verwirft ihn vor dem Belegdatum, bei anderer Zahlungsart und ohne Datum", () => {
    expect(gueltigesBezahltAm("privat", "2026-12-27", "2026-12-28")).toBeNull();
    expect(gueltigesBezahltAm("bank", "2027-01-04", "2026-12-28")).toBeNull();
    expect(gueltigesBezahltAm("kasse", "2027-01-04", "2026-12-28")).toBeNull();
    expect(gueltigesBezahltAm("privat", null, "2026-12-28")).toBeNull();
    expect(gueltigesBezahltAm("privat", "2027-01-04", null)).toBeNull();
  });
});
