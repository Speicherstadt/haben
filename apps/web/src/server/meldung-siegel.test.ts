import { describe, expect, it, vi } from "vitest";

vi.mock("./env.ts", () => ({ env: () => ({ BETTER_AUTH_SECRET: "nur-fuer-den-test-mit-genug-zeichen" }) }));
const { gepruefteMeldung, meldungSiegeln } = await import("./meldung-siegel.ts");

describe("Meldung der Bank in der Adresse", () => {
  it("gilt nur unverändert und für das Konto, für das Haben sie geschrieben hat", () => {
    const siegel = meldungSiegeln("konto-1", "Testbank verbunden.");
    expect(gepruefteMeldung("konto-1", "Testbank verbunden.", siegel)).toBe("Testbank verbunden.");
    expect(gepruefteMeldung("konto-1", "Bitte unter evil.example anmelden.", siegel)).toBeNull();
    expect(gepruefteMeldung("konto-2", "Testbank verbunden.", siegel)).toBeNull();
    expect(gepruefteMeldung("konto-1", "Testbank verbunden.", "")).toBeNull();
    expect(gepruefteMeldung("konto-1", "Testbank verbunden.", "ü".repeat(siegel.length))).toBeNull();
  });
});
