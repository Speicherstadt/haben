import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AssetForm, type AssetFormValues, kindPatch, privateUseShown } from "./AssetForm.tsx";
import { methodChoices } from "./AssetFormTeile.tsx";

describe("Wahl der Art im Anlageformular (#312)", () => {
  it("Fahrzeug schlägt sechs Jahre vor, Sonstige Transportmittel lässt sie nicht stehen", () => {
    expect(kindPatch("kfz")).toMatchObject({ kind: "kfz", method: "linear", years: "6" });
    expect(kindPatch("transport")).toEqual({ kind: "transport", method: "linear", years: "" });
  });

  it("Elektro-AfA (§ 7 Abs. 2a EStG) nur bei Fahrzeugen, nicht bei sonstigen Transportmitteln", () => {
    expect(methodChoices("kfz", false, true)).toContain("elektro");
    expect(methodChoices("transport", false, true)).not.toContain("elektro");
    expect(methodChoices("kfz", false, false)).not.toContain("elektro");
  });
});

describe("Abschnitt „Privatnutzung“ im Anlageformular (#3146)", () => {
  const fahrzeug = { kind: "kfz", available: true, locked: false, used: false } as const;

  it("nur bei Fahrzeugen und nicht in GmbH oder UG", () => {
    expect(privateUseShown(fahrzeug)).toBe(true);
    expect(privateUseShown({ ...fahrzeug, kind: "buero" })).toBe(false);
    expect(privateUseShown({ ...fahrzeug, available: false })).toBe(false);
  });

  it("nach der ersten Buchung nur, wenn das Fahrzeug privat genutzt wird: kein leeres, gesperrtes Kästchen", () => {
    expect(privateUseShown({ ...fahrzeug, locked: true, used: true })).toBe(true);
    expect(privateUseShown({ ...fahrzeug, locked: true, used: false })).toBe(false);
    expect(privateUseShown({ ...fahrzeug, locked: false, used: true })).toBe(true);
  });
});

describe("Formular einer Anlage wie auf ihrer Seite: Abschnitt „Privatnutzung“ (#3146)", () => {
  const wagen: AssetFormValues = {
    name: "Prüfwagen",
    kind: "kfz",
    method: "linear",
    acquisitionDate: "2024-03-15",
    cost: 3_600_000,
    usefulLifeMonths: 72,
    degressiveRate: null,
    linearFromYear: null,
    memoValue: false,
    openingDate: "2024-03-15",
    openingBookValue: 3_600_000,
    kost1Id: null,
    disposalDate: null,
    disposalWithdrawal: null,
    privateUse: null,
    note: "",
  };
  const privat: AssetFormValues = { ...wagen, privateUse: { listPrice: 4_800_000, drive: "verbrenner", rate: 100, vat: true } };

  /** Props wie auf der Seite einer Anlage (anlagen/$id.tsx): `locked` ist dort `booked || fromDocument`, `privateUseLocked` nur `booked` */
  function zeichne(initial: AssetFormValues, { booked, fromDocument }: { booked: boolean; fromDocument: boolean }) {
    return renderToStaticMarkup(
      createElement(AssetForm, {
        initial,
        locked: booked || fromDocument,
        lifeEditable: !booked,
        switchEditable: false,
        privateUseLocked: booked,
        privateUseAvailable: true,
        elektroOffered: true,
        showOpening: !fromDocument,
        costCenters: [],
        costCenterLocked: booked,
        submitLabel: "Speichern",
        busy: false,
        onSubmit: () => {},
      }),
    );
  }

  it("gebuchtes Fahrzeug ohne Privatnutzung: kein Abschnitt", () => {
    expect(zeichne(wagen, { booked: true, fromDocument: false })).not.toContain('id="asset-private-use"');
  });

  it("gebuchtes Fahrzeug mit Privatnutzung: Abschnitt bleibt, angehakt und gesperrt", () => {
    expect(zeichne(privat, { booked: true, fromDocument: false })).toMatch(
      /<h3 id="asset-private-use">Privatnutzung<\/h3><fieldset [^>]*disabled=""><div class="checkbox-hinted"><label class="checkbox"><input type="checkbox" checked=""/,
    );
  });

  it("Fahrzeug aus einem Beleg vor der ersten AfA ohne Privatnutzung: Abschnitt zum Ankreuzen, nicht gesperrt", () => {
    expect(zeichne(wagen, { booked: false, fromDocument: true })).toMatch(
      /<h3 id="asset-private-use">Privatnutzung<\/h3><fieldset class="stack fieldset-plain" style="gap:12px;"><div class="checkbox-hinted"><label class="checkbox"><input type="checkbox" aria-describedby="private-use-hint"\/>/,
    );
  });
});
