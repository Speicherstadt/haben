import { beforeAll, describe, expect, it } from "vitest";
import { csrfOptions } from "./csrf.ts";
import { ohneEndSchraegstriche } from "./pfad.ts";
import { withContentSecurityPolicy } from "./security-headers.ts";

/** Mit quadratischer Laufzeit dauert ein solcher Pfad mehrere Sekunden, linear unter einer Millisekunde */
const LANG = `/api/auth${"/".repeat(100_000)}x`;
const HOECHSTENS_MS = 500;

async function dauer(aufruf: () => unknown): Promise<number> {
  const start = performance.now();
  await aufruf();
  return performance.now() - start;
}

describe("Pfade mit vielen Schrägstrichen", () => {
  let handleAuth: typeof import("./auth.ts").handleAuth;

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: "postgres://localhost/haben",
      BETTER_AUTH_SECRET: "x".repeat(32),
      BETTER_AUTH_URL: "https://haben.example.de",
      HABEN_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"),
    });
    ({ handleAuth } = await import("./auth.ts"));
  }, 60_000);

  it("schneidet nur am Ende ab", () => {
    expect(["/a//", "/a/b/", "/a", "//", "/", "", "/a//b"].map(ohneEndSchraegstriche)).toEqual(["/a", "/a/b", "/a", "", "", "", "/a//b"]);
  });

  it("prüft Herkunft und Kopfzeilen in linearer Zeit", async () => {
    const request = new Request("https://haben.example.de/");
    const ctx = { request, pathname: LANG } as Parameters<NonNullable<typeof csrfOptions.filter>>[0];
    expect(await dauer(() => csrfOptions.filter!(ctx))).toBeLessThan(HOECHSTENS_MS);
    const html = new Response("", { headers: { "Content-Type": "text/html" } });
    expect(await dauer(() => withContentSecurityPolicy(html, LANG, "nonce", false))).toBeLessThan(HOECHSTENS_MS);
  });

  it.each(["GET", "POST"])("weist sie bei der Anmeldung mit 404 ab, bevor Better Auth sie liest (%s)", async (method) => {
    const antworten: Response[] = [];
    const ms = await dauer(async () => antworten.push(await handleAuth(new Request(`https://haben.example.de${LANG}`, { method }))));
    expect(antworten[0]!.status).toBe(404);
    expect(ms).toBeLessThan(HOECHSTENS_MS);
  });
});
