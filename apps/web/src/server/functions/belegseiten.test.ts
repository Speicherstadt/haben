import { expect, it, vi } from "vitest";
import { belegSeitenAngaben, belegSeitentext } from "../modules/belege/index.ts";
import { getBelegSeiten, getBelegSeitentext } from "./belegseiten.ts";

// Der Test führt die registrierten Handler aus und ersetzt die HTTP-Laufzeit.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      validator: () => ({ handler: (handler: unknown) => handler }),
    }),
  }),
}));
vi.mock("../middleware.ts", () => ({ readMiddleware: {} }));
vi.mock("../modules/belege/index.ts", () => ({
  belegFundstellen: vi.fn(),
  belegSeitenAngaben: vi.fn(() => ({ ok: false, grund: "unlesbar" })),
  belegSeitentext: vi.fn(),
}));

it.each(["inhaber", "steuerberatung"] as const)("reicht Archivquelle und Sitzungsrolle %s an die PDF-Leser weiter", async (rolle) => {
  const id = "25970000-0000-4000-8000-000000000001";
  const aufruf = {
    data: { id, archiv: "auftrag" as const, seite: 2 },
    context: { user: { id: "nutzer-2597", role: rolle } },
  };

  await getBelegSeiten(aufruf);
  await getBelegSeitentext(aufruf);

  const archiv = { quelle: "auftrag", rolle };
  expect(belegSeitenAngaben).toHaveBeenLastCalledWith("nutzer-2597", id, archiv);
  expect(belegSeitentext).toHaveBeenLastCalledWith("nutzer-2597", id, 2, archiv);
});
