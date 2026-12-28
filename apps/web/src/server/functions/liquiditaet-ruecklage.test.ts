import { expect, it, vi } from "vitest";

/* Steuer-Rücklage (#4219): Die Karte zeigt der Steuerberatung nur die Summe der Gewinnanteile, also bekommt sie auch nur diese. */

const M = vi.hoisted(() => ({ steuerRuecklageBericht: vi.fn() }));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const fn = { middleware: () => fn, validator: () => fn, handler: (h: unknown) => h };
    return fn;
  },
}));
vi.mock("../middleware.ts", () => ({ authMiddleware: {}, readMiddleware: {} }));
vi.mock("../modules/liquiditaet/index.ts", async (original) => ({ ...(await original<object>()), ...M }));

import { getSteuerRuecklage } from "./liquiditaet.ts";

const lesen = (role: string) =>
  (getSteuerRuecklage as unknown as (args: { context: { user: { role: string } } }) => Promise<unknown>)({ context: { user: { role } } });
const summen = { jahr: 2026, imJahr: 1_200_000, bisHeute: 900_000 };

it("nennt die Gesellschaften nur dem Inhaber, der Steuerberatung die Summe", async () => {
  const zeilen = [{ bezeichnung: "Atelier Nord GbR", betrag: 1_200_000 }];
  M.steuerRuecklageBericht.mockResolvedValue({ satz: 3_000, gewinnanteile: { ...summen, zeilen } });
  expect(await lesen("inhaber")).toEqual({ satz: 3_000, gewinnanteile: { ...summen, zeilen } });
  expect(await lesen("steuerberatung")).toEqual({ satz: 3_000, gewinnanteile: { ...summen, zeilen: [] } });
});

it("lässt den Bericht ohne Gewinnanteile und außerhalb des Einzelunternehmens, wie er ist", async () => {
  M.steuerRuecklageBericht.mockResolvedValueOnce({ satz: 3_000, gewinnanteile: null }).mockResolvedValueOnce(null);
  expect(await lesen("steuerberatung")).toEqual({ satz: 3_000, gewinnanteile: null });
  expect(await lesen("steuerberatung")).toBeNull();
});
