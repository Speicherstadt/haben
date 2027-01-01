import { afterEach, expect, it, vi } from "vitest";

/* Geschätzte Gewinnanteile in der Steuer-Rücklage (#4219): wer was bekommt und unter welchem Jahr und Konto gespeichert wird. */

const M = vi.hoisted(() => ({ steuerRuecklageBericht: vi.fn(), setGewinnanteile: vi.fn(async () => undefined) }));

// createServerFn liefert hier den Handler selbst
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const fn = { middleware: () => fn, validator: () => fn, handler: (h: unknown) => h };
    return fn;
  },
}));
vi.mock("../middleware.ts", () => ({ authMiddleware: {}, readMiddleware: {} }));
vi.mock("../modules/liquiditaet/index.ts", async (original) => ({ ...(await original<object>()), steuerRuecklageBericht: M.steuerRuecklageBericht }));
vi.mock("../modules/stammdaten/index.ts", async (original) => ({ ...(await original<object>()), setGewinnanteile: M.setGewinnanteile }));

import { getSteuerRuecklage, saveGewinnanteile } from "./liquiditaet.ts";

const lesen = (role: string) =>
  (getSteuerRuecklage as unknown as (args: { context: { user: { role: string } } }) => Promise<unknown>)({ context: { user: { role } } });
const speichern = (data: object) =>
  (saveGewinnanteile as unknown as (args: object) => Promise<void>)({ data, context: { user: { id: "konto-1", email: "max@firma.example" } } });

const zeilen = [{ bezeichnung: "Atelier Nord GbR", betrag: 1_200_000 }];
const summen = { jahr: 2026, imJahr: 1_200_000, bisHeute: 900_000 };

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

it("nennt die Gesellschaften nur dem Inhaber, der Steuerberatung die Summe", async () => {
  M.steuerRuecklageBericht.mockResolvedValue({ satz: 3_000, gewinnanteile: { ...summen, zeilen } });
  expect(await lesen("inhaber")).toEqual({ satz: 3_000, gewinnanteile: { ...summen, zeilen } });
  expect(await lesen("steuerberatung")).toEqual({ satz: 3_000, gewinnanteile: { ...summen, zeilen: [] } });
});

it("lässt den Bericht ohne Gewinnanteile und außerhalb des Einzelunternehmens, wie er ist", async () => {
  M.steuerRuecklageBericht.mockResolvedValueOnce({ satz: 3_000, gewinnanteile: null }).mockResolvedValueOnce(null);
  expect(await lesen("steuerberatung")).toEqual({ satz: 3_000, gewinnanteile: null });
  expect(await lesen("steuerberatung")).toBeNull();
});

it("schreibt die Gewinnanteile der Konto-ID zu, nicht der E-Mail-Adresse", async () => {
  await speichern({ jahr: 2026, zeilen });
  expect(M.setGewinnanteile).toHaveBeenCalledWith("konto-1", 2026, zeilen);
});

it("ein Formular aus dem alten Jahr, im neuen gespeichert, bestätigt die Schätzung nicht für das neue", async () => {
  // Die Seite steht seit Dezember offen: Feld „Anteil im ganzen Jahr 2026“, Meldung „Gewinnanteile für 2026 gespeichert.“
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-02T09:00:00Z") });
  await speichern({ jahr: 2026, zeilen });
  expect(M.setGewinnanteile).toHaveBeenCalledWith(expect.anything(), 2026, zeilen);
});
