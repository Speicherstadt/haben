import type { ParsedTransaction } from "@haben/import";
import { describe, expect, it } from "vitest";
import type { Tx } from "../../db/index.ts";
import { paypalDateiabgleich } from "./paypal-dateiabgleich.ts";

const ANZAHL = 2_000;

const zeile = (i: number, bankReference = `R-${i}`, amount = -100): ParsedTransaction => ({
  bookingDate: "2025-03-01",
  amount,
  currency: "EUR",
  counterpartyName: "",
  purpose: "",
  bankReference,
  index: i,
});

/** Die Datenbankabfrage liefert hier die Kandidaten; `lesezugriffe` zählt, wie oft ihre Referenz gelesen wird */
function datenbank(kandidaten: { id: string; reference: string | null; amount: number; currency: string }[]) {
  const zaehler = { lesezugriffe: 0 };
  const gezaehlt = kandidaten.map(({ reference, ...rest }) => ({
    ...rest,
    get reference() {
      zaehler.lesezugriffe++;
      return reference;
    },
  }));
  const tx = { select: () => ({ from: () => ({ innerJoin: () => ({ where: async () => gezaehlt }) }) }) } as unknown as Tx;
  return { tx, zaehler };
}

describe("paypalDateiabgleich: Abgleich über die Vergleichsfelder", () => {
  it("liest jeden Kandidaten nur beim Aufbau des Index, nicht je Zeile der Datei", async () => {
    const rows = Array.from({ length: ANZAHL }, (_, i) => zeile(i));
    const { tx, zaehler } = datenbank(rows.map((row) => ({ id: `id-${row.index}`, reference: row.bankReference!, amount: -100, currency: "EUR" })));
    // eine Abfrage je Block, der Stellvertreter liefert bei jeder alle Kandidaten
    const treffer = await paypalDateiabgleich(tx, "konto", rows.slice(0, 1_000), "datei");
    expect(treffer.size).toBe(1_000);
    expect(zaehler.lesezugriffe).toBeLessThanOrEqual(3 * ANZAHL);
  });

  it("vergleicht Referenz ohne Zeitanhang, Betrag und Währung und behält die Reihenfolge", async () => {
    const { tx } = datenbank([
      { id: "b", reference: "R-1/T0001", amount: -100, currency: "EUR" },
      { id: "betrag", reference: "R-1", amount: -200, currency: "EUR" },
      { id: "waehrung", reference: "R-1", amount: -100, currency: "USD" },
      { id: "gebuehr", reference: "R-1/T0002-gebuehr", amount: -100, currency: "EUR" },
      { id: "a", reference: "R-1", amount: -100, currency: "EUR" },
      { id: "ohne", reference: null, amount: -100, currency: "EUR" },
    ]);
    const rows = [zeile(0, "R-1"), zeile(1, "R-1/T0003-gebuehr"), zeile(2, "R-2"), zeile(3, "")];
    const treffer = await paypalDateiabgleich(tx, "konto", rows, "datei");
    expect([...treffer].map(([row, ids]) => [row.index, ids])).toEqual([
      [0, ["b", "a"]],
      [1, ["gebuehr"]],
    ]);
  });
});
