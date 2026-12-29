import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { envSchema } from "./env.ts";
import { fetchAnZiel, GesperrtesZiel, zielAufloesen, zielPruefen } from "./ziel.ts";

/* Schalter für gehostete Instanzen: Er sperrt zusätzlich das eigene Netz. Die Vorgabe ohne ihn prüft ziel.test.ts. */
const INTERN = [
  "127.0.0.1",
  "127.8.9.1",
  "::1",
  "10.1.2.3",
  "172.16.0.1",
  "172.31.255.254",
  "192.168.1.1",
  "100.64.0.1",
  "100.127.255.254",
  "fc00::1",
  "fd12:3456::1",
  "::ffff:10.0.0.1",
  "64:ff9b::7f00:1",
  "169.254.1.2",
];
const OEFFENTLICH = ["93.184.216.34", "172.32.0.1", "100.128.0.1", "2001:4860:4860::8888", "::ffff:93.184.216.34"];
const anfrage = () => ({ signal: AbortSignal.timeout(2000), headers: {} });

describe("HABEN_NUR_OEFFENTLICHE_ZIELE", () => {
  beforeEach(() => {
    vi.stubEnv("HABEN_NUR_OEFFENTLICHE_ZIELE", "true");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(INTERN)("sperrt %s, auch für FinTS", async (host) => {
    expect(await zielAufloesen(host)).toEqual({ gesperrt: host });
    await expect(zielPruefen(host)).rejects.toThrow("eigenen Netz");
  });

  it.each(OEFFENTLICH)("lässt %s zu", async (host) => {
    expect(await zielAufloesen(host)).toEqual({ adressen: [host] });
  });

  it("sperrt auch einen Namen, der nach innen auflöst, direkt und über den ausgehenden Proxy", async () => {
    await expect(fetchAnZiel("http://localhost:1/", anfrage())).rejects.toBeInstanceOf(GesperrtesZiel);
    for (const name of ["HTTP_PROXY", "http_proxy"]) vi.stubEnv(name, "http://127.0.0.1:1");
    for (const name of ["NO_PROXY", "no_proxy"]) vi.stubEnv(name, "");
    await expect(fetchAnZiel("http://localhost:1/", anfrage())).rejects.toBeInstanceOf(GesperrtesZiel);
  });

  it("ohne den Schalter und mit false bleibt das eigene Netz erlaubt", async () => {
    for (const wert of ["false", undefined]) {
      vi.stubEnv("HABEN_NUR_OEFFENTLICHE_ZIELE", wert);
      for (const host of INTERN) expect(await zielAufloesen(host)).toEqual({ adressen: [host] });
    }
  });

  it("die Prüfung beim Start nimmt nur true und false", () => {
    const feld = envSchema.shape.HABEN_NUR_OEFFENTLICHE_ZIELE;
    expect(feld.parse(undefined)).toBe(false);
    expect(feld.parse("true")).toBe(true);
    expect(feld.safeParse("ja").success).toBe(false);
  });
});
