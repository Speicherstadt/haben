import { expect, it, vi } from "vitest";
import { schliesseBelegseiten, vorschaubild } from "./belegseiten.ts";
import { textPdf } from "./test-text-pdf.ts";

vi.mock("../../db/index.ts", () => ({ db: {}, schema: {} }));
vi.mock("../../env.ts", () => ({ env: () => ({}) }));
vi.mock("../../storage.ts", () => ({}));

it("bricht beim Schließen auch das dritte, noch wartende Listenbild ab", async () => {
  const lauf = Promise.allSettled(["a", "b", "c"].map((key) => vorschaubild(key, async () => textPdf(["Test"]))));
  schliesseBelegseiten();
  const status = (await lauf).map((ergebnis) => ergebnis.status);
  schliesseBelegseiten();
  expect(status).toEqual(["rejected", "rejected", "rejected"]);
});
