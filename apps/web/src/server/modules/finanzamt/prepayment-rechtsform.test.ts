import { describe, expect, it, vi } from "vitest";

// Ohne Datenbank: Die Firma ist eine GbR; was prepaymentBasis sonst liest, darf für sie gar nicht erst geladen werden
vi.mock("../stammdaten/index.ts", () => ({ loadCompany: async () => ({ rechtsform: "gbr" }) }));
vi.mock("../jahreserklaerung/index.ts", () => ({}));
vi.mock("../../db/actor.ts", () => ({}));
vi.mock("../../db/index.ts", () => ({}));
vi.mock("../auswertungen/index.ts", () => ({}));
vi.mock("../elster/index.ts", () => ({}));

import { prepaymentBasisFor } from "./finanzamt.ts";

/*
 * Die Seite Finanzamt lädt die Prognose der Einkommensteuer-Vorauszahlungen nur im Einzelunternehmen. Für eine GbR
 * lehnt prepaymentBasis ab (#639); die Seite darf daran nicht scheitern, sie bekommt keine Prognose.
 */
describe("Prognose der Vorauszahlungen auf der Seite Finanzamt", () => {
  it.each(["gbr", "gmbh", "ug"] as const)("%s: keine", async (rechtsform) => {
    expect(await prepaymentBasisFor(rechtsform, "2026-03-01")).toBeNull();
  });
});
