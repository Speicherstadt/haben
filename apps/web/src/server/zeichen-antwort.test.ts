import { ZeichenFehler } from "@haben/dokumente";
import { describe, expect, it } from "vitest";
import { zeichenMiddleware } from "./zeichen-antwort.ts";

const abruf = (handler: () => Promise<unknown>) =>
  (zeichenMiddleware.options.server as unknown as (o: { next: () => Promise<unknown> }) => Promise<unknown>)({ next: handler });

describe("Datei-Abruf mit einem Zeichen, das keine Schrift setzt (#4573)", () => {
  it("antwortet mit der Meldung als Text statt mit einem Serverfehler", async () => {
    const antwort = (await abruf(() => Promise.reject(new ZeichenFehler("Es steht in „<b>東</b>“.")))) as Response;
    expect(antwort.status).toBe(409);
    expect(antwort.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(antwort.headers.get("x-content-type-options")).toBe("nosniff");
    expect(antwort.headers.get("cache-control")).toBe("private, no-store");
    expect(await antwort.text()).toBe("Es steht in „<b>東</b>“.");
  });

  it("lässt Antworten und andere Fehler durch", async () => {
    const ergebnis = { response: new Response("ok") };
    expect(await abruf(() => Promise.resolve(ergebnis))).toBe(ergebnis);
    const fehler = new Error("Datenbank weg");
    await expect(abruf(() => Promise.reject(fehler))).rejects.toBe(fehler);
  });
});
