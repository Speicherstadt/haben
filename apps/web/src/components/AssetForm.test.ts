import { CAR_DRIVES, type CarPrivateUse } from "@haben/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AssetForm, type AssetFormValues, kindPatch, privateUseShown } from "./AssetForm.tsx";
import { methodChoices } from "./AssetFormTeile.tsx";
import { assetState, readAsset } from "./asset-form-lesen.ts";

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

  it("gebuchtes Fahrzeug mit Privatnutzung: Abschnitt bleibt, als Auskunft statt gesperrter Felder (#3161)", () => {
    expect(zeichne(privat, { booked: true, fromDocument: false })).toMatch(/<h3 id="asset-private-use">Privatnutzung<\/h3><p[ >]/);
  });

  it("Fahrzeug aus einem Beleg vor der ersten AfA ohne Privatnutzung: Abschnitt zum Ankreuzen, nicht gesperrt", () => {
    expect(zeichne(wagen, { booked: false, fromDocument: true })).toMatch(
      /<h3 id="asset-private-use">Privatnutzung<\/h3><fieldset class="stack fieldset-plain" style="gap:12px;"><label class="checkbox"><input type="checkbox"\/>/,
    );
  });
});

describe("Gebuchte Privatnutzung als Auskunft statt gesperrter Felder (#3161)", () => {
  const wagen: AssetFormValues = {
    name: "Firmenwagen",
    kind: "kfz",
    method: "linear",
    acquisitionDate: "2024-03-15",
    cost: 4_000_000,
    usefulLifeMonths: 72,
    degressiveRate: null,
    linearFromYear: null,
    memoValue: false,
    openingDate: "2025-01-01",
    openingBookValue: 3_444_444,
    kost1Id: null,
    disposalDate: null,
    disposalWithdrawal: null,
    privateUse: null,
    note: "",
  };
  // Listenpreis mit Cent: der Satz nennt ihn wie eingetragen, gerechnet wird mit 48.000 €
  const verbrenner: CarPrivateUse = { listPrice: 4_805_000, drive: "verbrenner", rate: 100, vat: true };
  const elektro: CarPrivateUse = { listPrice: 5_880_000, drive: "elektro", rate: 25, vat: true };
  // Ohne Vorsteuer beim Kauf (oder als Kleinunternehmer) speichert Haben die Privatnutzung ohne Umsatzsteuer
  const hybrid: CarPrivateUse = { listPrice: 4_500_000, drive: "hybrid", rate: 50, vat: false };

  /** Props wie auf der Seite einer Anlage (anlagen/$id.tsx) nach der ersten AfA-Buchung */
  function abschnitt(privateUse: CarPrivateUse, booked = true): string {
    const html = renderToStaticMarkup(
      createElement(AssetForm, {
        initial: { ...wagen, privateUse },
        locked: booked,
        lifeEditable: !booked,
        switchEditable: false,
        privateUseLocked: booked,
        privateUseAvailable: true,
        elektroOffered: true,
        showOpening: true,
        costCenters: [],
        costCenterLocked: booked,
        submitLabel: "Speichern",
        busy: false,
        onSubmit: () => {},
      }),
    );
    const treffer = html.match(/<section class="form-section" aria-labelledby="asset-private-use">(.*?)<\/section>/s);
    expect(treffer, "Abschnitt „Privatnutzung“").not.toBeNull();
    return treffer![1]!;
  }
  const text = (html: string) => html.replace(/<[^>]+>/g, "").replaceAll("\u00a0", " ");
  const GRUND = "Die Werte stehen fest, weil mit der ersten AfA-Buchung auch die Privatnutzung gebucht ist.";

  it("Verbrenner: Bruttolistenpreis, Satz, Entnahme je Monat, Umsatzsteuer und Grund, ohne Bedienelemente", () => {
    const html = abschnitt(verbrenner);
    expect(html).not.toMatch(/<(input|select|textarea|button|fieldset)\b/);
    expect(text(html)).toBe(
      "Privatnutzung" +
        "Privat genutzt nach der Listenpreismethode: Bruttolistenpreis 48.050,00 €, Antrieb Verbrenner, Satz 1 %. " +
        "Das sind 480,00 € Entnahme je Monat, dazu 72,96 € Umsatzsteuer auf 384,00 € (1 % des Listenpreises abzüglich 20 %). " +
        GRUND,
    );
  });

  it("Elektro mit 0,25 %: Umsatzsteuer vom vollen Listenpreis", () => {
    expect(text(abschnitt(elektro))).toBe(
      "Privatnutzung" +
        "Privat genutzt nach der Listenpreismethode: Bruttolistenpreis 58.800,00 €, Antrieb Elektro, Satz 0,25 %. " +
        "Das sind 147,00 € Entnahme je Monat, dazu 89,38 € Umsatzsteuer auf 470,40 € (1 % des Listenpreises abzüglich 20 %). " +
        GRUND,
    );
  });

  it("Plug-in-Hybrid mit 0,5 % ohne Umsatzsteuer", () => {
    expect(text(abschnitt(hybrid))).toBe(
      "Privatnutzung" +
        `Privat genutzt nach der Listenpreismethode: Bruttolistenpreis 45.000,00 €, Antrieb ${CAR_DRIVES.hybrid}, Satz 0,5 %. ` +
        "Das sind 225,00 € Entnahme je Monat, ohne Umsatzsteuer. " +
        GRUND,
    );
  });

  it("ungebucht bleiben die Felder wie bisher, ohne Auskunft", () => {
    const html = abschnitt(elektro, false);
    expect(html).toMatch(/<input type="checkbox" checked=""[^>]*\/>Auch privat genutzt/);
    expect(html).toContain("Bruttolistenpreis (€)");
    expect(text(html)).not.toContain(GRUND);
  });

  it("Speichern einer gebuchten Anlage schickt dieselbe Privatnutzung mit, wie sie gespeichert ist (samePrivateUse am Server)", () => {
    for (const privateUse of [verbrenner, elektro, hybrid]) {
      const stand = { ...assetState({ ...wagen, privateUse }), name: "Firmenwagen neu", note: "Winterreifen" };
      expect(readAsset(stand, true, true).values?.privateUse).toEqual(privateUse);
    }
  });
});
