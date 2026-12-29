import { describe, expect, it } from "vitest";
import { slidingWindow } from "./oauth-rate-limit.ts";

describe("Rate-Limit der OAuth-Endpunkte", () => {
  it("zählt je Schlüssel im gleitenden Fenster", () => {
    const window = slidingWindow(10);
    expect([0, 1, 2].map((now) => window.limited("a", 2, 100, now))).toEqual([false, false, true]);
    expect(window.limited("b", 2, 100, 2)).toBe(false);
    expect(window.limited("a", 2, 100, 200)).toBe(false);
  });

  it("merkt sich höchstens so viele Schlüssel wie erlaubt und vergisst den am längsten ungenutzten zuerst", () => {
    const window = slidingWindow(3);
    for (const key of ["a", "b", "c"]) window.limited(key, 1, 1000, 0);
    // „a“ meldet sich wieder und bleibt deshalb; „b“ macht Platz für „d“
    expect(window.limited("a", 1, 1000, 1)).toBe(true);
    window.limited("d", 1, 1000, 2);
    expect(window.size()).toBe(3);
    expect(window.limited("a", 1, 1000, 3)).toBe(true);
    expect(window.limited("b", 1, 1000, 4)).toBe(false);
    for (let i = 0; i < 1000; i++) window.limited(`x${i}`, 1, 1000, 5);
    expect(window.size()).toBe(3);
  });
});
