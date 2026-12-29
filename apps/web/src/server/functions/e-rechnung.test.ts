// „vertrieb“ sieht Rechnungen, lädt ihr XML aber nicht herunter: Die Funktion gibt ihm keine Darstellung (#3902)
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  Object.assign(process.env, {
    DATABASE_URL: "postgres://x:x@127.0.0.1:1/x",
    BETTER_AUTH_SECRET: "x".repeat(40),
    BETTER_AUTH_URL: "http://localhost:4200",
    HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
  });
});
vi.mock("@tanstack/react-start", async (o) => ({
  ...(await o<object>()),
  createServerFn: () => {
    const kette = { middleware: () => kette, validator: () => kette, handler: (fn: unknown) => fn };
    return kette;
  },
}));
const lesen = vi.fn(async () => ({ art: "ansicht" }));
vi.mock("../modules/rechnungen/index.ts", async (o) => ({ ...(await o<object>()), rechnungERechnung: lesen }));

describe("E-Rechnung für „vertrieb“", () => {
  it("„vertrieb“ bekommt die E-Rechnung einer festgeschriebenen Rechnung nicht", async () => {
    const { getRechnungERechnung } = await import("./e-rechnung.ts");
    const fn = getRechnungERechnung as unknown as (a: unknown) => Promise<unknown>;
    expect(await fn({ data: "x", context: { user: { id: "u", role: "vertrieb" } } })).toEqual({ art: "keine" });
    expect(lesen).not.toHaveBeenCalled();
  }, 60_000);
});
