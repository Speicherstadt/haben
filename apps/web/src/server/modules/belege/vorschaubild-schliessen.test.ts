import { expect, it, vi } from "vitest";
import { pdfLeser, schliessePdfLeser } from "../../pdf-leser.ts";
import { pdfDienst } from "./pdf-dienst.ts";
import { schliesseBelegseiten, vorschaubild } from "./belegseiten.ts";
import { textPdf } from "./test-text-pdf.ts";
import { ersteSeite } from "./vorschaubild.ts";

vi.mock("../../db/index.ts", () => ({ db: {}, schema: {} }));
vi.mock("../../env.ts", () => ({ env: () => ({}) }));
vi.mock("../../storage.ts", () => ({}));

it("nutzt auch nach einem Neustart denselben Leser wie das Briefpapier", () => {
  try {
    expect(pdfDienst().leser).toBe(pdfLeser().leser);
    schliessePdfLeser();
    expect(pdfDienst().leser).toBe(pdfLeser().leser);
  } finally {
    schliesseBelegseiten();
  }
});

it("bricht beim Schließen auch das dritte, noch wartende Listenbild ab", async () => {
  const lauf = Promise.allSettled(["a", "b", "c"].map((key) => vorschaubild(key, async () => textPdf(["Test"]))));
  schliesseBelegseiten();
  const status = (await lauf).map((ergebnis) => ergebnis.status);
  schliesseBelegseiten();
  expect(status).toEqual(["rejected", "rejected", "rejected"]);
});

it("fordert nach dem Schließen zwischen Seitenangaben und Bild keinen neuen Auftrag an", async () => {
  const ende = new AbortController();
  const pageImage = vi.fn();
  const info = async () => ({ pages: 1, sizes: [{ width: 595, height: 842 }] });
  const lauf = ersteSeite({ info, pageImage }, { key: "a", load: () => textPdf(["Test"]) }, ende.signal);
  ende.abort();
  await expect(lauf).rejects.toThrow();
  expect(pageImage).not.toHaveBeenCalled();
});
