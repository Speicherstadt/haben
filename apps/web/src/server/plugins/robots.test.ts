import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ROBOTS_TAG } from "../security-headers.ts";
import robots from "./robots.ts";

type Hook = (response: Response) => void;

function registrieren(): Hook {
  let hook: Hook | undefined;
  // definePlugin gibt die Funktion unverändert zurück; der Hook ist das Einzige, was sie registriert
  (robots as unknown as (app: unknown) => void)({ hooks: { hook: (_name: string, f: Hook) => (hook = f) } });
  return hook!;
}

describe("Nitro-Plugin robots", () => {
  it("setzt X-Robots-Tag auf Antworten, die Nitro vor der Middleware ausliefert (#2559)", () => {
    const antwort = new Response("body", { headers: { "Cache-Control": "public, max-age=31536000, immutable" } });
    registrieren()(antwort);
    expect(antwort.headers.get("x-robots-tag")).toBe(ROBOTS_TAG);
    expect(antwort.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  });

  it("fasst eine Antwort mit dem Header und unveränderlichen Köpfen nicht an", () => {
    const antwort = new Response(null, { status: 307, headers: { "X-Robots-Tag": ROBOTS_TAG } });
    Object.defineProperty(antwort.headers, "set", {
      value: () => {
        throw new TypeError("immutable");
      },
    });
    expect(() => registrieren()(antwort)).not.toThrow();
  });
});

describe("Einbindung des noindex (#2559)", () => {
  it("vite.config.ts registriert das Nitro-Plugin robots.ts", () => {
    expect(readFileSync(new URL("../../../vite.config.ts", import.meta.url), "utf8")).toContain("./src/server/plugins/robots.ts");
  });

  it("der Seitenkopf der Wurzel enthält meta robots noindex", async () => {
    const { Route } = await import("../../routes/__root.tsx");
    const head = (Route.options.head as unknown as () => { meta: Record<string, string>[] })();
    expect(head.meta).toContainEqual({ name: "robots", content: "noindex" });
  });
});
