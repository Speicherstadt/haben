import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", async (original) => ({ ...(await original<object>()), useServerFn: (fn: unknown) => fn }));
vi.mock("../server/functions/vivid.ts", () => ({ connectVivid: async () => ({}) }));
vi.mock("../lib/heute.ts", () => ({ useHeute: () => "2026-11-20" }));
vi.mock("./FormDialog.tsx", () => ({ FormDialog: ({ children }: { children: unknown }) => children }));
import { VividDialog } from "./VividDialog.tsx";

type Props = Parameters<typeof VividDialog>[0];
const konto = (syncedTo: string | null, fetchFrom?: string) => ({ name: "Rücklage", syncedTo, ohneAbruf: false, ...(fetchFrom && { fetchFrom }) });
const abrufenAb = (konten: object[] | null) =>
  /value="(\d\d\.\d\d\.\d{4})"/.exec(
    renderToStaticMarkup(
      createElement(VividDialog, {
        verbindung: konten && ({ accounts: konten } as unknown as Props["verbindung"]),
        onErgebnis: async () => {},
        onClose: () => {},
      }),
    ),
  )?.[1];

describe("„Umsätze abrufen ab“ im Dialog von Vivid (#2478)", () => {
  it("behält bei „Zugang ändern“ den Tag eines Kontos, das Haben noch nie abgerufen hat", () => {
    expect(abrufenAb([konto("2026-11-19", "2026-09-15"), konto(null, "2026-10-01")])).toBe("01.10.2026");
  });

  it("steht beim Verbinden und ohne solches Konto auf dem Jahresbeginn", () => {
    expect(abrufenAb(null)).toBe("01.01.2026");
    expect(abrufenAb([konto("2026-11-19", "2026-09-15")])).toBe("01.01.2026");
  });
});
