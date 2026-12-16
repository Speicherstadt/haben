import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Die FinTS-Produktnummer (#654, #2423): zuerst FINTS_PRODUKT_ID, dann die Datei, die das offizielle Image mitbringt.
 * Ohne beides, also im eigenen Build und in der Entwicklung, bleibt FinTS aus.
 */

describe("FinTS-Produktnummer", () => {
  let ordner: string;
  beforeEach(() => {
    ordner = mkdtempSync(join(tmpdir(), "fints-produkt-"));
    vi.resetModules();
    vi.stubEnv("FINTS_PRODUKT_ID", "");
    vi.stubEnv("DATABASE_URL", "postgres://test@localhost/test");
    vi.stubEnv("BETTER_AUTH_URL", "https://haben.example.de");
    vi.stubEnv("BETTER_AUTH_SECRET", "x".repeat(32));
    vi.stubEnv("HABEN_ENCRYPTION_KEY", Buffer.alloc(32).toString("base64"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(ordner, { recursive: true, force: true });
  });
  const load = () => import("./fints-produkt.ts");
  /** Die Datei, wie das Containerfile sie schreibt (ohne Zeilenende) oder wie jemand sie von Hand anlegt (mit) */
  const eingebaut = (inhalt: string) => {
    const datei = join(ordner, "fints-produkt-id");
    writeFileSync(datei, inhalt);
    return datei;
  };

  it("lässt FinTS ohne Nummer aus (Build ohne das Secret) und sagt, was der Betreiber tut", async () => {
    const produkt = await load();
    // Mit Pfad: Im Dev-Container liegt das Repository unter /app, eine dort angelegte Datei gälte sonst als eingebaut
    const fehlt = join(ordner, "fehlt");
    expect(produkt.fintsConfigured(fehlt)).toBe(false);
    expect(produkt.fintsProdukt(fehlt)).toBeNull();
    expect(() => produkt.fintsProduktOderFehler(fehlt)).toThrow(
      "FinTS ist nicht eingerichtet: Dieser Build bringt keine Registrierungsnummer mit. Der Betreiber nimmt das offizielle Image oder trägt eine eigene in FINTS_PRODUKT_ID ein.",
    );
  });

  it("nimmt die Nummer, die das offizielle Image mitbringt", async () => {
    const produkt = await load();
    expect(produkt.fintsProdukt(eingebaut("EINGEBAUT0123456789"))).toEqual({ id: "EINGEBAUT0123456789", version: expect.stringMatching(/^\d+\.\d+$/) });
    expect(produkt.fintsProdukt(eingebaut("EINGEBAUT0123456789\n"))?.id).toBe("EINGEBAUT0123456789");
  });

  it("gilt mit der eingebauten Nummer als eingerichtet", async () => {
    const produkt = await load();
    const datei = eingebaut("EINGEBAUT0123456789");
    expect(produkt.fintsConfigured(datei)).toBe(true);
    expect(produkt.fintsProduktOderFehler(datei).id).toBe("EINGEBAUT0123456789");
  });

  it("zieht FINTS_PRODUKT_ID der eingebauten Nummer vor", async () => {
    vi.stubEnv("FINTS_PRODUKT_ID", "EIGENE0123456789");
    const produkt = await load();
    expect(produkt.fintsProdukt(eingebaut("EINGEBAUT0123456789"))?.id).toBe("EIGENE0123456789");
  });

  it("übergeht eine Datei, deren Inhalt keine Nummer sein kann", async () => {
    const produkt = await load();
    for (const inhalt of ["", "ABC DEF", "A".repeat(26), "ZEILE1\nZEILE2"]) expect(produkt.fintsProdukt(eingebaut(inhalt))).toBeNull();
  });

  it("nimmt die Nummer des Betreibers und die Version von Haben", async () => {
    vi.stubEnv("FINTS_PRODUKT_ID", "ABCDEF0123456789ABCDEF012");
    const produkt = await load();
    expect(produkt.fintsConfigured()).toBe(true);
    expect(produkt.fintsProdukt()).toEqual({ id: "ABCDEF0123456789ABCDEF012", version: expect.stringMatching(/^\d+\.\d+$/) });
  });

  it("Angriff: Das Containerfile schreibt die Nummer nur aus dem Build-Secret in die Datei, die Haben liest", async () => {
    const { FINTS_PRODUKT_DATEI } = await load();
    const containerfile = readFileSync(new URL("../../../../../../Containerfile", import.meta.url), "utf8");
    expect(containerfile).toContain(`< /run/secrets/fints_produkt_id > ${FINTS_PRODUKT_DATEI}`);
    // Im Dev-Container liegt das Repository unter /app: Eine dort angelegte Datei darf nicht in einen Commit geraten
    expect(readFileSync(new URL("../../../../../../.gitignore", import.meta.url), "utf8")).toContain(`\n/${FINTS_PRODUKT_DATEI.split("/").at(-1)}\n`);
    // ARG und ENV blieben in docker history und docker inspect lesbar
    expect(containerfile).not.toMatch(/^(ARG|ENV|LABEL)\b.*FINTS/im);
  });

  it("startet nicht mit einer Nummer, die keine sein kann", async () => {
    vi.stubEnv("FINTS_PRODUKT_ID", "ABC DEF");
    const { env } = await import("../../env.ts");
    expect(() => env()).toThrow(/FINTS_PRODUKT_ID/);
    vi.stubEnv("FINTS_PRODUKT_ID", "A".repeat(26));
    vi.resetModules();
    const zweiter = await import("../../env.ts");
    expect(() => zweiter.env()).toThrow(/FINTS_PRODUKT_ID/);
  });

  it("kürzt die Version auf Haupt- und Nebenversion, höchstens fünf Zeichen (HKVVB an..5)", async () => {
    const { fintsProduktVersion } = await load();
    expect(fintsProduktVersion("0.9.0")).toBe("0.9");
    expect(fintsProduktVersion("0.10.3")).toBe("0.10");
    expect(fintsProduktVersion("12.345.1")).toBe("12.34");
  });
});
