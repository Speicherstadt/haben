import { describe, expect, it } from "vitest";
import { leasedVehicleState, type LeasedVehicleValues, readLeasedVehicle } from "./leased-vehicle-form-lesen.ts";

// Listenpreise, deren Bruchteil schon auf volle 100 € aufgeht: gleich, ob vor oder nach dem Bruchteil abgerundet wird (#3123)
const wagen: LeasedVehicleValues = {
  name: "Leasingwagen",
  listPrice: 8_000_000,
  drive: "elektro",
  rate: 25,
  vat: true,
  leaseStart: "2025-07-15",
  leaseEnd: null,
  note: "",
};

const neu = (patch: Partial<ReturnType<typeof leasedVehicleState>>) => ({ ...leasedVehicleState(null), ...patch });

describe("readLeasedVehicle", () => {
  it("gibt die gespeicherten Werte unverändert zurück, auch einen Satz abseits des Vorschlags", () => {
    const gespeichert = { ...wagen, rate: 100 as const, leaseEnd: "2026-06-30", note: "R-AB 123" };
    const { values, errors, suggestion } = readLeasedVehicle(leasedVehicleState(gespeichert));
    expect(Object.values(errors).every((e) => e === null)).toBe(true);
    expect(suggestion).toBe(25);
    expect(values).toEqual(gespeichert);
  });

  it("schlägt den Satz nach dem Beginn des Leasings vor (BMF 05.11.2021, Rdnr. 23)", () => {
    // 80.000 €: bis Juni 2025 über der Grenze von 70.000 €, danach unter 100.000 €
    expect(readLeasedVehicle(neu({ listPrice: "80.000,00", leaseStart: "2025-06-30" })).rate).toBe(50);
    expect(readLeasedVehicle(neu({ listPrice: "80.000,00", leaseStart: "2025-07-01" })).rate).toBe(25);
    expect(readLeasedVehicle(neu({ listPrice: "80.000,00", leaseStart: "2025-07-01", drive: "verbrenner" })).rate).toBe(100);
    // Von Hand gewählt bleibt der Satz
    expect(readLeasedVehicle(neu({ listPrice: "80.000,00", leaseStart: "2025-07-01", rate: 100, rateTouched: true })).rate).toBe(100);
  });

  it("rechnet den Monat wie beim Firmenwagen", () => {
    const { monthly } = readLeasedVehicle(neu({ listPrice: "80.000,00", leaseStart: "2025-07-15" }));
    expect(monthly).toMatchObject({ withdrawal: 20_000, vatBase: 64_000, vat: 12_160 });
    expect(readLeasedVehicle(neu({ listPrice: "80.000,00", leaseStart: "2025-07-15", vat: false })).monthly).toMatchObject({ withdrawal: 20_000, vat: 0 });
  });

  it("meldet jedes fehlende Feld und speichert nichts", () => {
    const { values, errors, monthly } = readLeasedVehicle(neu({ name: "  " }));
    expect(values).toBeNull();
    expect(monthly).toBeNull();
    expect(errors).toEqual({
      name: "Trag eine Bezeichnung ein.",
      listPrice: "Trag den Bruttolistenpreis ein, etwa 45.000,00.",
      leaseStart: "Wähle den Tag, ab dem du das Fahrzeug nutzt.",
      leaseEnd: null,
    });
  });

  it("lehnt ein Ende vor dem Beginn ab; ein leeres Ende ist null", () => {
    const fertig = { name: "Wagen", listPrice: "80.000,00", leaseStart: "2026-03-01" };
    expect(readLeasedVehicle(neu({ ...fertig, leaseEnd: "2026-02-28" })).errors.leaseEnd).toBe("Das Ende liegt vor dem Beginn.");
    expect(readLeasedVehicle(neu({ ...fertig, leaseEnd: "2026-03-01" })).values?.leaseEnd).toBe("2026-03-01");
    expect(readLeasedVehicle(neu(fertig)).values?.leaseEnd).toBeNull();
  });
});
