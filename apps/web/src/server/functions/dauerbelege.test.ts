import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveDauerbeleg } from "./dauerbelege.ts";

/*
 * saveDauerbeleg ohne hochgeladene Datei (#3298): Mit `beleg` kommt die Datei aus dem Speicher (derselbe SHA-256 wie der
 * Beleg), ohne `beleg` bleibt „Ohne Dokument kein Beleg.“ Die Server Function wird mit ersetzter HTTP-Laufzeit ausgeführt.
 */
const M = vi.hoisted(() => ({
  createDauerbeleg: vi.fn(),
  createDauerbelegAusBeleg: vi.fn(),
  updateDauerbeleg: vi.fn(),
  vorlageAusBeleg: vi.fn(),
  formContext: vi.fn(async () => ({ suppliers: [], categories: [], kleinunternehmer: false, today: "2026-12-16" })),
}));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    middleware: () => ({
      validator: (pruefen: (data: unknown) => unknown) => ({
        handler: (h: (args: { data: unknown; context: unknown }) => unknown) => async (args: { data: unknown; context: unknown }) =>
          h({ ...args, data: pruefen(args.data) }),
      }),
      handler: (h: (args: { context: unknown }) => unknown) => async (args: { context: unknown }) => h(args),
    }),
  }),
}));
vi.mock("../middleware.ts", () => ({ authMiddleware: {} }));
vi.mock("../modules/stammdaten/index.ts", () => ({
  listContactChoices: vi.fn(async () => []),
  loadCompany: vi.fn(async () => ({ kontenrahmen: "SKR03", kleinunternehmer: false })),
}));
// formContext holt seit #2825 auch die Kostenstellen; der Baustein zieht die Konfiguration (AUTH_SECRET) beim Laden
vi.mock("../modules/kostenstellen/index.ts", () => ({ listCostCenters: vi.fn(async () => []) }));
vi.mock("../modules/belege/index.ts", async () => {
  const { z } = await import("zod");
  return {
    dauerbelegInputSchema: z.object({
      name: z.string(),
      supplierName: z.string(),
      supplierUstId: z.string(),
      supplierContactId: z.string().nullable(),
      reference: z.string(),
      payment: z.enum(["bank", "privat", "kasse"]),
      amounts: z.array(z.object({ taxRate: z.number(), net: z.number(), tax: z.number(), category: z.string(), description: z.string() })),
      taxShown: z.boolean(),
      kleinbetrag: z.boolean(),
      note: z.string(),
      recurrence: z.string(),
      nextDate: z.string(),
      startDate: z.string().nullable(),
      endDate: z.string().nullable(),
      dueDays: z.number(),
    }),
    DAUERBELEG_AKTIONEN: ["pausieren", "fortsetzen", "beenden"],
    bookAndAllocateSchema: z.object({}).loose(),
    MAX_DOCUMENT_SIZE: 20 * 1024 * 1024,
    createDauerbeleg: M.createDauerbeleg,
    createDauerbelegAusBeleg: M.createDauerbelegAusBeleg,
    updateDauerbeleg: M.updateDauerbeleg,
    vorlageAusBeleg: M.vorlageAusBeleg,
  };
});

const belegId = "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
const VORLAGE = {
  name: "Abschlag Nordlicht Energie",
  supplierName: "Nordlicht Energie",
  supplierUstId: "",
  supplierContactId: null,
  reference: "",
  payment: "bank",
  amounts: [{ taxRate: 1900, net: 12100, tax: 2299, category: "sonstiges", description: "Abschlag Strom" }],
  taxShown: true,
  kleinbetrag: false,
  note: "",
  recurrence: "P1M",
  nextDate: "2027-01-01",
  startDate: "2027-01-01",
  endDate: null,
  dueDays: 0,
};

const speichern = saveDauerbeleg as unknown as (args: { data: unknown; context: { user: { id: string } } }) => Promise<{ id: string }>;

function formular(eintraege: Record<string, string> = {}): FormData {
  const data = new FormData();
  data.set("vorlage", JSON.stringify(VORLAGE));
  for (const [name, wert] of Object.entries(eintraege)) data.set(name, wert);
  return data;
}

const aufruf = (data: unknown) => ({ data, context: { user: { id: "nutzer-1" } } });

describe("saveDauerbeleg aus einem Beleg (#3298)", () => {
  beforeEach(() => {
    for (const fn of Object.values(M)) fn.mockReset();
    M.createDauerbeleg.mockResolvedValue({ id: "vorlage-upload" });
    M.createDauerbelegAusBeleg.mockResolvedValue({ id: "vorlage-aus-beleg" });
    M.updateDauerbeleg.mockResolvedValue({ id: "vorlage-geaendert" });
    M.vorlageAusBeleg.mockResolvedValue(null);
  });

  it("nimmt mit beleg keine Datei an und lädt sie aus dem Speicher", async () => {
    const ergebnis = await speichern(aufruf(formular({ beleg: belegId })));
    expect(M.createDauerbelegAusBeleg).toHaveBeenCalledWith("nutzer-1", belegId, expect.objectContaining({ name: "Abschlag Nordlicht Energie" }));
    expect(M.createDauerbeleg).not.toHaveBeenCalled();
    expect(ergebnis).toEqual({ id: "vorlage-aus-beleg" });
  });

  it("verlangt ohne Datei und ohne Beleg weiterhin eine Datei", async () => {
    await expect(speichern(aufruf(formular()))).rejects.toThrow("Vertrag oder Dauerrechnung fehlt. Ohne Dokument kein Beleg.");
    expect(M.createDauerbeleg).not.toHaveBeenCalled();
    expect(M.createDauerbelegAusBeleg).not.toHaveBeenCalled();
  });

  it("behandelt eine ungültige Beleg-Kennung wie keine", async () => {
    await expect(speichern(aufruf(formular({ beleg: "quatsch" })))).rejects.toThrow("Ohne Dokument kein Beleg.");
    expect(M.createDauerbelegAusBeleg).not.toHaveBeenCalled();
  });

  it("legt mit hochgeladener Datei weiterhin direkt an", async () => {
    const form = formular();
    form.set("datei", new File([new TextEncoder().encode("%PDF-1.4\n%%EOF\n")], "vertrag.pdf", { type: "application/pdf" }));
    const ergebnis = await speichern(aufruf(form));
    expect(M.createDauerbeleg).toHaveBeenCalledWith(
      "nutzer-1",
      expect.objectContaining({ name: "Abschlag Nordlicht Energie" }),
      expect.objectContaining({ filename: "vertrag.pdf" }),
    );
    expect(M.createDauerbelegAusBeleg).not.toHaveBeenCalled();
    expect(ergebnis).toEqual({ id: "vorlage-upload" });
  });
});
