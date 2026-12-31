import { RenderProcessError } from "@haben/dokumente";
import { describe, expect, it } from "vitest";
import { pdfFehlerMiddleware } from "./pdf-fehler.ts";

/** Die Middleware mit einer Anfrage, die `next` beantwortet */
const anfrage = (next: () => Promise<Response>) => pdfFehlerMiddleware.options.server!({ next } as never) as unknown as Promise<Response>;

describe("Antwort, wenn beim Abruf eines PDFs der Render-Prozess endet", () => {
  it("nennt die Meldung", async () => {
    const antwort = await anfrage(() => Promise.reject(new RenderProcessError("Kassenbuch konnte nicht erzeugt werden.")));
    expect([antwort.status, await antwort.text()]).toEqual([422, "Kassenbuch konnte nicht erzeugt werden."]);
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
