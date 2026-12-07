import { describe, expect, it, vi } from "vitest";

vi.mock("../server/functions/leistungen.ts", () => ({ billManyEntries: vi.fn() }));

const { vormonat } = await import("./ServiceBillingOverview.tsx");

/* Knopf „Vormonat“ beim Abrechnen mehrerer Kunden (#2552): erster und letzter Tag des Monats davor */

describe("vormonat", () => {
  it("nimmt den ganzen Monat davor, auch über den Jahreswechsel und im Schaltjahr", () => {
    expect(vormonat("2026-12-06")).toEqual({ von: "2026-11-01", bis: "2026-11-30" });
    expect(vormonat("2026-01-01")).toEqual({ von: "2025-12-01", bis: "2025-12-31" });
    expect(vormonat("2026-03-31")).toEqual({ von: "2026-02-01", bis: "2026-02-28" });
    expect(vormonat("2028-03-15")).toEqual({ von: "2028-02-01", bis: "2028-02-29" });
  });
});
