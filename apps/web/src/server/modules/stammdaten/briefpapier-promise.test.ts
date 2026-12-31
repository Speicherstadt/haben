import { expect, it, vi } from "vitest";

vi.mock("./briefpapier-pdf-prozess.ts", () => ({ unterlegeBriefpapierBegrenzt: async (pdf: Uint8Array) => new Uint8Array([...pdf, 42]) }));
const { mitBriefpapier } = await import("./briefpapier.ts");

it("legt das Briefpapier auch unter ein PDF, das als Promise kommt", async () => {
  const briefkopf = { backgroundPdf: new Uint8Array([9]) } as Parameters<typeof mitBriefpapier>[1];
  expect(await mitBriefpapier(Promise.resolve(new Uint8Array([1, 2])), briefkopf)).toEqual(new Uint8Array([1, 2, 42]));
  expect(await mitBriefpapier(Promise.resolve({ pdf: new Uint8Array([3]), filename: "x.pdf" }), briefkopf)).toEqual({
    pdf: new Uint8Array([3, 42]),
    filename: "x.pdf",
  });
});
