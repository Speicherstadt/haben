import { createMemoryHistory, createRootRoute, createRouter } from "@tanstack/react-router";
import { readFileSync } from "node:fs";
import { H3 } from "nitro/h3";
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

/**
 * Der Einstieg des Servers: die Middleware aus vite.config.ts in ihrer Reihenfolge (ohne die Sperre der App, die eine Datenbank
 * braucht), dahinter Better Auth unter /api/auth und sonst der Router, wie TanStack Start ihn nach dem Pfad fragt
 */
async function einstieg(handleAuth: (request: Request) => Promise<Response>) {
  const config = readFileSync(new URL("../../vite.config.ts", import.meta.url), "utf8");
  const [, liste = ""] = /\n {6}handlers: \[([\s\S]*?)\],\n/.exec(config) ?? [];
  const dateien = [...liste.matchAll(/route: "\/\*\*", middleware: true, handler: "\.\/src\/server\/([\w-]+)\.ts"/g)].map((treffer) => treffer[1]!);
  expect(dateien.at(-1)).toBe("app-lock-middleware");
  const app = new H3();
  for (const datei of dateien.slice(0, -1)) app.use((await import(`./${datei}.ts`)).default);
  const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });
  app.all("/api/auth/**", (event) => handleAuth(event.req));
  app.all("/**", (event) => {
    router.getMatchedRoutes(new URL(event.req.url).pathname);
    return "Seite";
  });
  return app;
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

  it.each(["/api/auth", "/a", "", "/_serverFn"])("weist sie am Einstieg mit 404 ab, vor Better Auth und dem Router (%s)", async (anfang) => {
    const app = await einstieg(handleAuth);
    for (const folge of ["/".repeat(100_000), "\\".repeat(100_000), "/./".repeat(30_000), "/\\".repeat(50_000)]) {
      for (const method of ["GET", "POST"]) {
        const antworten: Response[] = [];
        const ms = await dauer(async () => antworten.push(await app.request(`https://haben.example.de${anfang}${folge}x/`, { method })));
        expect(ms).toBeLessThan(HOECHSTENS_MS);
        expect(antworten[0]!.status).toBe(404);
      }
    }
  });

  it("lässt Adressen mit wenigen Schrägstrichen hintereinander durch", async () => {
    const app = await einstieg(async () => new Response("Anmeldung"));
    for (const pfad of ["/", "/a//b", "//a", "/a//", "/a///b", `/rechnungen?suche=${"/".repeat(50)}`]) {
      expect.soft(await (await app.request(`https://haben.example.de${pfad}`)).text(), pfad).toBe("Seite");
    }
    expect(await (await app.request("https://haben.example.de/api/auth//sign-in")).text()).toBe("Anmeldung");
  });
});
