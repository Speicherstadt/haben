import { beforeEach, describe, expect, it, vi } from "vitest";

describe("Einrichtung des eBay-Kontolöschungs-Empfangs", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllEnvs();
    vi.stubEnv("DATABASE_URL", "postgres://localhost/nur_test");
    vi.stubEnv("BETTER_AUTH_SECRET", "x".repeat(32));
    vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
    vi.stubEnv("HABEN_ENCRYPTION_KEY", Buffer.alloc(32).toString("base64"));
    for (const field of ["EBAY_DELETION_URL", "EBAY_DELETION_TOKEN", "EBAY_DELETION_CONNECTION_ID"]) vi.stubEnv(field, "");
  });
  it("ist standardmäßig ausgeschaltet", async () => {
    expect((await import("./env.ts")).env().EBAY_DELETION_URL).toBeUndefined();
  });
  it("hält eine unvollständige Einrichtung deaktiviert, ohne andere Funktionen zu sperren", async () => {
    vi.stubEnv("EBAY_DELETION_URL", "https://meldungen.example/api/eingang/ebay-kontoloeschung");
    expect((await requireEnv()).EBAY_DELETION_CONNECTION_ID).toBeUndefined();
  });
  it("lehnt HTTP und zusätzliche URL-Bestandteile ab", async () => {
    vi.stubEnv("EBAY_DELETION_URL", "http://meldungen.example/api/eingang/ebay-kontoloeschung?token=geheim");
    vi.stubEnv("EBAY_DELETION_TOKEN", "t".repeat(32));
    vi.stubEnv("EBAY_DELETION_CONNECTION_ID", "00000000-0000-4000-8000-000000000001");
    await expect(requireEnv()).rejects.toThrow();
  });
});

async function requireEnv() {
  return (await import("./env.ts")).env();
}
