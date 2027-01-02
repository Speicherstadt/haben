import { RenderProcessError, ZeichenFehler } from "@haben/dokumente";
import { describe, expect, it } from "vitest";
import { pdfFehlerMiddleware } from "./pdf-fehler.ts";

/** Die Middleware mit einer Anfrage, die `next` beantwortet */
const anfrage = (next: () => Promise<Response>) => pdfFehlerMiddleware.options.server!({ next } as never) as unknown as Promise<Response>;

describe("Antwort, wenn ein PDF beim Abruf nicht entsteht", () => {
  it("nennt die Meldung, wenn der Render-Prozess endet", async () => {
    const antwort = await anfrage(() => Promise.reject(new RenderProcessError("Kassenbuch konnte nicht erzeugt werden.")));
    expect([antwort.status, await antwort.text()]).toEqual([422, "Kassenbuch konnte nicht erzeugt werden."]);
  });

  it("nennt ein Zeichen, das keine Schrift setzt, als Text, den der Browser nicht als HTML liest (#4573)", async () => {
    const antwort = await anfrage(() => Promise.reject(new ZeichenFehler("Es steht in „<b>東</b>“.")));
    expect([antwort.status, await antwort.text()]).toEqual([422, "Es steht in „<b>東</b>“."]);
    expect(antwort.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(antwort.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("lässt jeden anderen Fehler einen internen bleiben", async () => {
    const fehler = new Error("connect ECONNREFUSED");
    await expect(anfrage(() => Promise.reject(fehler))).rejects.toBe(fehler);
  });

  it("gibt sonst weiter, was die Anfrage ergibt", async () => {
    const antwort = new Response("PDF");
    await expect(anfrage(async () => antwort)).resolves.toBe(antwort);
  });
});
