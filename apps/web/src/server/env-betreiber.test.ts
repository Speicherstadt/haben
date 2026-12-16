import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Betreiber-Angaben (#949): HABEN_BETREIBER_NAME und drei Links erscheinen unten in der Navigation und auf der Anmeldeseite.
 * Ohne die Variablen ändert sich nichts; Adressen sind nur mit https:// gültig, sonst startet Haben nicht.
 */

const ADRESSEN = ["HABEN_BETREIBER_SUPPORT_URL", "HABEN_BETREIBER_IMPRESSUM_URL", "HABEN_BETREIBER_DATENSCHUTZ_URL"] as const;

describe("Betreiber-Angaben", () => {
  beforeEach(() => {
    vi.resetModules();
    for (const key of ["HABEN_BETREIBER_NAME", ...ADRESSEN]) vi.stubEnv(key, "");
    vi.stubEnv("DATABASE_URL", "postgres://test@localhost/test");
    vi.stubEnv("BETTER_AUTH_URL", "https://haben.example.de");
    vi.stubEnv("BETTER_AUTH_SECRET", "x".repeat(32));
    vi.stubEnv("HABEN_ENCRYPTION_KEY", Buffer.alloc(32).toString("base64"));
  });
  afterEach(() => vi.unstubAllEnvs());
  const load = async () => (await import("./env.ts")).env();
  const angaben = async () => (await import("./env.ts")).betreiberAngaben();

  it("ohne die Variablen ist kein Betreiber gesetzt", async () => {
    const werte = await load();
    for (const key of ["HABEN_BETREIBER_NAME", ...ADRESSEN]) expect(werte, key).not.toHaveProperty(key);
    await expect(angaben()).resolves.toBeNull();
  });

  it("nimmt Name und https-Adressen an, der Name ohne Leerzeichen am Rand", async () => {
    vi.stubEnv("HABEN_BETREIBER_NAME", "  Muster Hosting ");
    vi.stubEnv("HABEN_BETREIBER_SUPPORT_URL", "https://hilfe.muster-hosting.example/support");
    vi.stubEnv("HABEN_BETREIBER_IMPRESSUM_URL", "https://muster-hosting.example/impressum");
    vi.stubEnv("HABEN_BETREIBER_DATENSCHUTZ_URL", "https://muster-hosting.example/datenschutz?stand=2026");
    await expect(load()).resolves.toMatchObject({
      HABEN_BETREIBER_NAME: "Muster Hosting",
      HABEN_BETREIBER_SUPPORT_URL: "https://hilfe.muster-hosting.example/support",
    });
    await expect(angaben()).resolves.toEqual({
      name: "Muster Hosting",
      supportUrl: "https://hilfe.muster-hosting.example/support",
      impressumUrl: "https://muster-hosting.example/impressum",
      datenschutzUrl: "https://muster-hosting.example/datenschutz?stand=2026",
    });
  });

  it("jede Angabe wirkt für sich: ein einzelner Link ohne Name genügt", async () => {
    vi.stubEnv("HABEN_BETREIBER_IMPRESSUM_URL", "https://muster-hosting.example/impressum");
    await expect(angaben()).resolves.toEqual({ name: null, supportUrl: null, impressumUrl: "https://muster-hosting.example/impressum", datenschutzUrl: null });
  });

  it.each(ADRESSEN)("%s: lehnt eine Adresse ohne https:// ab und nennt die Variable", async (variable) => {
    for (const adresse of [
      "http://muster-hosting.example/seite",
      "muster-hosting.example/seite",
      "//muster-hosting.example/seite",
      "javascript:alert(1)",
      "ftp://muster-hosting.example/seite",
      "   ",
    ]) {
      vi.resetModules();
      vi.stubEnv(variable, adresse);
      await expect(load(), adresse).rejects.toThrow(new RegExp(`${variable}.*nur https://-Adressen`, "s"));
    }
  });

  it.each(ADRESSEN)("%s: lehnt Zugangsdaten in der Adresse ab", async (variable) => {
    vi.stubEnv(variable, "https://nutzer:passwort@muster-hosting.example/seite");
    await expect(load()).rejects.toThrow(new RegExp(`${variable}.*nur https://-Adressen`, "s"));
  });

  it("lehnt einen zu langen oder leeren Namen ab", async () => {
    vi.stubEnv("HABEN_BETREIBER_NAME", "M".repeat(81));
    await expect(load()).rejects.toThrow(/HABEN_BETREIBER_NAME/);
    vi.resetModules();
    vi.stubEnv("HABEN_BETREIBER_NAME", "   ");
    await expect(load()).rejects.toThrow(/HABEN_BETREIBER_NAME/);
  });
});
