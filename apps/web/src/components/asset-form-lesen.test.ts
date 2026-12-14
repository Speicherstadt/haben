import { describe, expect, it } from "vitest";
import type { AssetFormValues } from "./AssetForm.tsx";
import { assetState, readAsset } from "./asset-form-lesen.ts";

const pkw: AssetFormValues = {
  name: "VW Passat",
  kind: "kfz",
  method: "linear",
  acquisitionDate: "2026-03-15",
  cost: 3_000_000,
  usefulLifeMonths: 72,
  degressiveRate: null,
  linearFromYear: null,
  memoValue: false,
  openingDate: "",
  openingBookValue: 0,
  kost1Id: "1ba4a840-cc02-49a4-90be-c13c2fb4c389",
  disposalDate: null,
  disposalWithdrawal: null,
  privateUse: null,
  note: "",
};

describe("readAsset", () => {
  it("gibt die gespeicherten Werte unverändert zurück", () => {
    const { values, errors } = readAsset(assetState(pkw), false);
    expect(Object.values(errors).every((e) => e === null)).toBe(true);
    expect(values).toEqual(pkw);
  });

  it("nennt fehlende Angaben je Feld und gibt dann keine Werte", () => {
    const { values, errors } = readAsset({ ...assetState(pkw), name: " ", years: "", cost: "abc" }, true);
    expect(values).toBeNull();
    expect(errors.name).toBe("Trag eine Bezeichnung ein.");
    expect(errors.years).toContain("Nutzungsdauer");
    expect(errors.cost).not.toBeNull();
    expect(errors.openingDate).toBe("Wähle den ersten Tag in Haben.");
  });

  it("verlangt als ersten Tag in Haben einen Monatsersten oder den Anschaffungstag (#2714)", () => {
    const uebernahme = { ...assetState({ ...pkw, acquisitionDate: "2025-10-01" }), openingDate: "2025-12-31", openingBookValue: "1.140,00" };
    const falsch = readAsset(uebernahme, true);
    expect(falsch.values).toBeNull();
    expect(falsch.errors.openingDate).toBe(
      "Der 31.12.2025 ist der letzte Tag des Jahres: Nimm den 01.01.2026 als ersten Tag in Haben; der Restbuchwert gilt zum Vortag.",
    );
    // Der Anschaffungstag gilt beim Wechsel unter dem Jahr; ein gesperrter Tag hält das Speichern nicht auf
    expect(readAsset({ ...uebernahme, openingDate: "2025-10-01" }, true).values).not.toBeNull();
    expect(readAsset(uebernahme, true, true).values).not.toBeNull();
  });

  it("nimmt bei der Privatnutzung den Vorschlag, bis der Satz von Hand gewählt ist", () => {
    const privat = { ...assetState(pkw), privateUsed: true, listPrice: "40.000,00", drive: "verbrenner" as const };
    const vorschlag = readAsset(privat, false);
    expect(vorschlag.effectiveRate).toBe(vorschlag.suggestion);
    expect(vorschlag.values?.privateUse?.rate).toBe(vorschlag.suggestion);
    const vonHand = readAsset({ ...privat, rate: 50, rateTouched: true }, false);
    expect(vonHand.values?.privateUse?.rate).toBe(50);
    expect(vonHand.monthly).not.toBeNull();
  });

  it("verlangt bei Privatnutzung einen Listenpreis", () => {
    const { values, errors } = readAsset({ ...assetState(pkw), privateUsed: true, listPrice: "" }, false);
    expect(values).toBeNull();
    expect(errors.listPrice).not.toBeNull();
  });

  describe("Batterieabschlag (#3132)", () => {
    const zoe = { ...assetState({ ...pkw, acquisitionDate: "2018-03-15" }), privateUsed: true, listPrice: "45.000,00", drive: "elektro" as const };

    it("mindert die Entnahme um 25,4 kWh × 250 € (BMF-Beispiel 1), Erstzulassung vorbelegt mit dem Jahr der Anschaffung", () => {
      const gelesen = readAsset({ ...zoe, batteryCapacity: "25,4" }, false);
      expect(gelesen.batteryOffered).toBe(true);
      expect(gelesen.batteryDeduction).toBe(635_000);
      expect(gelesen.monthly).toMatchObject({ withdrawal: 38_600, vatBase: 36_000 });
      expect(gelesen.values?.privateUse).toEqual({
        listPrice: 4_500_000,
        drive: "elektro",
        rate: 100,
        vat: true,
        battery: { capacity: 25_400, firstRegistrationYear: 2018 },
      });
      const gebraucht = readAsset({ ...zoe, batteryCapacity: "25,4", firstRegistration: "2015", firstRegistrationTouched: true }, false);
      expect(gebraucht.values?.privateUse?.battery).toEqual({ capacity: 25_400, firstRegistrationYear: 2015 });
    });

    it("ohne Kapazität kein Abschlag; bei 0,5 %, ab 2023, beim Elektroauto ab 2019 oder beim Verbrenner geht eine getippte Kapazität nicht mit", () => {
      expect(readAsset(zoe, false).values?.privateUse).not.toHaveProperty("battery");
      for (const anders of [
        { ...zoe, rate: 50 as const, rateTouched: true },
        { ...zoe, acquisitionDate: "2023-02-01" },
        { ...zoe, acquisitionDate: "2020-06-01", rate: 100 as const, rateTouched: true },
        { ...zoe, drive: "verbrenner" as const },
      ]) {
        const gelesen = readAsset({ ...anders, batteryCapacity: "25,4" }, false);
        expect(gelesen.batteryOffered).toBe(false);
        expect(gelesen.values?.privateUse).not.toHaveProperty("battery");
      }
    });

    it("nennt eine unlesbare Kapazität und eine Erstzulassung nach der Anschaffung am Feld", () => {
      const kapazitaet = readAsset({ ...zoe, batteryCapacity: "viel" }, false);
      expect(kapazitaet.values).toBeNull();
      expect(kapazitaet.errors.batteryCapacity).toBe("Trag die Batteriekapazität in kWh ein, etwa 25,4, oder lass das Feld leer.");
      const jahr = readAsset({ ...zoe, batteryCapacity: "25,4", firstRegistration: "2019", firstRegistrationTouched: true }, false);
      expect(jahr.values).toBeNull();
      expect(jahr.errors.firstRegistration).toBe("Trag ein Jahr bis 2018 ein; die Erstzulassung liegt nicht nach der Anschaffung.");
      expect(readAsset({ ...zoe, batteryCapacity: "25,4", firstRegistration: "18", firstRegistrationTouched: true }, false).errors.firstRegistration).toBe(
        "Trag das Jahr vierstellig ein, etwa 2016.",
      );
    });

    it("liest eine gespeicherte Kapazität samt Erstzulassung unverändert zurück", () => {
      const gespeichert: AssetFormValues = {
        ...pkw,
        acquisitionDate: "2018-03-15",
        privateUse: { listPrice: 4_500_000, drive: "hybrid", rate: 100, vat: true, battery: { capacity: 9_800, firstRegistrationYear: 2016 } },
      };
      const state = assetState(gespeichert);
      expect(state).toMatchObject({ batteryCapacity: "9,8", firstRegistration: "2016", firstRegistrationTouched: true });
      expect(readAsset(state, false).values).toEqual(gespeichert);
    });

    it("beim gespeicherten Neuwagen folgt das Jahr weiter der Anschaffung, wenn sie berichtigt wird", () => {
      const neu: AssetFormValues = {
        ...pkw,
        acquisitionDate: "2018-03-15",
        privateUse: { listPrice: 4_500_000, drive: "hybrid", rate: 100, vat: true, battery: { capacity: 9_800, firstRegistrationYear: 2018 } },
      };
      const state = assetState(neu);
      expect(state.firstRegistrationTouched).toBe(false);
      const berichtigt = readAsset({ ...state, acquisitionDate: "2019-02-01" }, false);
      expect(berichtigt.firstRegistrationText).toBe("2019");
      expect(berichtigt.values?.privateUse?.battery).toEqual({ capacity: 9_800, firstRegistrationYear: 2019 });
    });
  });

  it("Entnahme (#1970): Entnahmewert und Vorsteuer beim Kauf gehen nur mit Abgangsdatum mit", () => {
    const entnahme = { ...assetState(pkw), disposalDate: "2027-03-20", disposalKind: "entnahme" as const, withdrawalValue: "800,00", withdrawalInputVat: true };
    expect(readAsset(entnahme, false).values?.disposalWithdrawal).toEqual({ value: 80_000, inputVat: true });
    expect(readAsset({ ...entnahme, disposalKind: "abgang" }, false).values?.disposalWithdrawal).toBeNull();
    expect(readAsset({ ...entnahme, disposalDate: "" }, false).values?.disposalWithdrawal).toBeNull();
    expect(readAsset(assetState({ ...pkw, disposalDate: "2027-03-20", disposalWithdrawal: { value: 0, inputVat: false } }), false).values).toMatchObject({
      disposalWithdrawal: { value: 0, inputVat: false },
    });
  });

  it("Entnahme ohne gültigen Entnahmewert ist ein Fehler am Feld", () => {
    const { values, errors } = readAsset({ ...assetState(pkw), disposalDate: "2027-03-20", disposalKind: "entnahme", withdrawalValue: "" }, false);
    expect(values).toBeNull();
    expect(errors.withdrawalValue).toContain("Entnahmewert");
  });
});
