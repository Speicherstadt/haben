import { describe, expect, it } from "vitest";
import { PASSKEY_NAME_MAX, passkeyNameError, suggestPasskeyName } from "./passkey-name.ts";

describe("Namensvorschlag für einen Passkey (#2301)", () => {
  it.each([
    [
      "Safari auf iPhone",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    ],
    ["Safari auf iPad", "Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1"],
    ["Safari auf Mac", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15"],
    [
      "Chrome auf iPhone",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
    ],
    [
      "Firefox auf iPhone",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/132.0 Mobile/15E148 Safari/605.1.15",
    ],
    ["Firefox auf Linux", "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0"],
    ["Firefox auf Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0"],
    ["Chrome auf Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"],
    ["Edge auf Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70"],
    ["Chrome auf Mac", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"],
    ["Chrome auf Linux", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"],
    ["Chrome auf Android", "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"],
    ["Edge auf Android", "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0"],
    [
      "Samsung Internet auf Android",
      "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
    ],
    ["Opera auf Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/116.0.0.0"],
    ["Chrome auf Linux", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36"],
    ["Chrome auf ChromeOS", "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"],
  ])("%s", (name, userAgent) => {
    expect(suggestPasskeyName(userAgent)).toBe(name);
  });

  it("ohne erkannten Browser das System, ohne beides „Passkey“", () => {
    // In-App-Browser auf dem iPhone: WebKit ohne Version/ und ohne eigenes Kürzel
    expect(suggestPasskeyName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148")).toBe("iPhone");
    expect(suggestPasskeyName("curl/8.7.1")).toBe("Passkey");
    expect(suggestPasskeyName("")).toBe("Passkey");
    expect(suggestPasskeyName(undefined)).toBe("Passkey");
  });

  it("jeder Vorschlag ist selbst ein gültiger Name", () => {
    expect(passkeyNameError(suggestPasskeyName("Mozilla/5.0 (Linux; Android 14) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36"))).toBeNull();
  });
});

describe("Name eines Passkeys prüfen (#2301)", () => {
  it("getrimmt nicht leer", () => {
    for (const name of ["", "   ", "\t\n", undefined, null, 42, ["Laptop"]]) expect(passkeyNameError(name)).toBe("Gib dem Passkey einen Namen.");
  });

  it("nur unsichtbare Zeichen gelten als leer, Steuerzeichen sind nicht erlaubt", () => {
    for (const name of ["\u200b", "\u00a0\u3000", "\ufeff\u200d"]) expect(passkeyNameError(name)).toBe("Gib dem Passkey einen Namen.");
    for (const name of ["Lap\u0000top", "Lap\ttop", "Handy\nalt"]) expect(passkeyNameError(name)).toBe("Der Name darf keine Steuerzeichen enthalten.");
    expect(passkeyNameError("Firefox auf Linux")).toBeNull();
  });

  it(`höchstens ${PASSKEY_NAME_MAX} Zeichen, Leerzeichen am Rand zählen nicht`, () => {
    expect(passkeyNameError("x".repeat(PASSKEY_NAME_MAX))).toBeNull();
    expect(passkeyNameError(`  ${"x".repeat(PASSKEY_NAME_MAX)}  `)).toBeNull();
    expect(passkeyNameError("x".repeat(PASSKEY_NAME_MAX + 1))).toBe(`Der Name hat höchstens ${PASSKEY_NAME_MAX} Zeichen.`);
  });

  it("ein normaler Name geht", () => {
    expect(passkeyNameError("YubiKey am Schlüsselbund")).toBeNull();
  });
});
