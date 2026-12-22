import { describe, expect, it } from "vitest";
import { mitVorab } from "../../e2e/vorab.ts";

const JIT = "bun .output/server/index.mjs";
const AOT = "bun --aot-program-file .output/haben-server.aot";
/** Dateinamen aus BUN_OPTIONS, ohne den Pfad des Checkouts */
const optionen = (umgebung: NodeJS.ProcessEnv) => (umgebung.BUN_OPTIONS ?? "").split(" ").map((o) => o.replace(/^(--preload=).*\//, "$1"));

// Dass die Dateien im Server wirken, prüfen keep-alive.spec.ts und belege-steuern-fremdwaehrung.spec.ts
describe("mitVorab (e2e/vorab.ts)", () => {
  it("lädt die Dateien im normalen Server über BUN_OPTIONS und behält andere Optionen", () => {
    const umgebung = mitVorab(JIT, { BUN_OPTIONS: "--smol", E2E_BMF_STUB: "1" });
    expect(optionen(umgebung)).toEqual(["--preload=keep-alive-preload.ts", "--preload=bmf-stub.ts", "--smol"]);
    expect(umgebung.E2E_AOT_VORAB).toBeUndefined();
  });

  it("lässt die nachgebaute Kursliste ohne E2E_BMF_STUB weg", () => {
    expect(optionen(mitVorab(JIT, {}))).toEqual(["--preload=keep-alive-preload.ts"]);
  });

  it("schaltet sie im vorab übersetzten Server über eine Variable ein: mit --preload in BUN_OPTIONS startet er nicht", () => {
    expect(mitVorab(AOT, { BUN_OPTIONS: "--smol" })).toEqual({ BUN_OPTIONS: "--smol", E2E_AOT_VORAB: "1" });
  });

  it("nimmt dem vorab übersetzten Server hinter dem TLS-Proxy der SSO-Tests die geerbten Preloads", () => {
    const proxy = mitVorab("bun e2e/sso-production-server.ts", {});
    expect(mitVorab(AOT, proxy)).toEqual({ BUN_OPTIONS: "", E2E_AOT_VORAB: "1" });
    expect(optionen(mitVorab(JIT, proxy))).toEqual(["--preload=keep-alive-preload.ts"]);
  });
});
