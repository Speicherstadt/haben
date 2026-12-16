import { fehlendeAngaben, type LayoutBeispiel } from "@haben/dokumente";
import { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { pdfLeser, schliessePdfLeser } from "../../pdf-leser.ts";
import { layoutSeiten } from "./layout-pdf.ts";

vi.mock("../../env.ts", () => ({ env: () => ({}) }));
afterAll(schliessePdfLeser);
afterEach(() => {
  vi.restoreAllMocks();
});

const setzen = (mainFileContent: string) => NodeCompiler.create().pdf({ mainFileContent });

it("liest eine umgebrochene Anschrift in der linken Spalte und erkennt den fehlenden Ort", async () => {
  const beispiel: LayoutBeispiel = { art: "mahnung", name: "Spalten", data: { author: "Firma", recipient: ["10969 Berlin"] } };
  const spalten = (ort: string) => setzen(`#grid(columns: (60mm, 60mm), [10969], [Firma], [${ort}], [Mahnung])`);
  expect(fehlendeAngaben(beispiel, await layoutSeiten(spalten("Berlin")))).toEqual([]);
  expect(fehlendeAngaben(beispiel, await layoutSeiten(spalten("")))).toEqual(["Anschrift des Empfängers („10969 Berlin“)"]);
});

it("ordnet schräge Vermerke ihrer Seite zu und unterscheidet sie vom Wort Entwurf im Fließtext", async () => {
  const beispiel: LayoutBeispiel = { art: "mahnung", name: "Entwurf", data: { author: "Firma", recipient: [], draft: "ENTWURF" } };
  const pdf = setzen(`Firma
#place(center + horizon, rotate(-45deg, text(48pt)[ENTWURF]))
#pagebreak()
Entwurf einer Zeichnung
#pagebreak()
ENTWURF`);
  expect(fehlendeAngaben(beispiel, await layoutSeiten(pdf, "ENTWURF"))).toEqual(["Vermerk „ENTWURF“ auf Seite 2"]);
});

it("bricht bei einer gekürzten Textebene die Prüfung ab", async () => {
  vi.spyOn(pdfLeser().leser, "pageText").mockResolvedValueOnce({ width: 595, height: 842, lines: [], truncated: true });
  await expect(layoutSeiten(setzen("Probe"))).rejects.toThrow("Unvollständige Textebene");
});

it("wertet eine abgebrochene Suche nicht als fehlenden Vermerk", async () => {
  vi.spyOn(pdfLeser().leser, "search").mockResolvedValueOnce({ hits: [], truncated: true });
  await expect(layoutSeiten(setzen("Probe"), "ENTWURF")).rejects.toThrow("Unvollständige Suche");
});
