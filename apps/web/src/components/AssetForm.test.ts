import { CAR_DRIVES, type CarPrivateUse } from "@haben/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AssetForm, type AssetFormValues, kindPatch, privateUseShown } from "./AssetForm.tsx";
import { AssetBasics, AssetDepreciation, methodChoices, rateHint, rateOptions } from "./AssetFormTeile.tsx";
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

describe("Satz je Monat der Privatnutzung (#3148)", () => {
  it("nennt je Satz, wofür er gilt, und markiert den Vorschlag in der Bezeichnung", () => {
    const options = rateOptions(25, "2025-03-01");
    expect(options.map((o) => [o.value, o.label])).toEqual([
      ["100", "1 %"],
      ["50", "0,5 %"],
      ["25", "0,25 % (Vorschlag)"],
    ]);
    expect(options.map((o) => o.description)).toEqual([
      "Verbrenner, Hybride ohne Begünstigung und jedes Auto, das vor 2019 angeschafft wurde",
      "Ab 2019 angeschafft: begünstigter Plug-in-Hybrid oder Elektroauto über 70.000\u00a0€ Listenpreis",
      "Ab 2019 angeschafft: Elektroauto bis 70.000\u00a0€ Listenpreis",
    ]);
  });

  it("Preisgrenze nach dem Anschaffungsdatum wie electricPriceLimit, ohne Datum allgemein", () => {
    expect(rateOptions(100, "2023-12-31")[2]!.description).toBe("Ab 2019 angeschafft: Elektroauto bis 60.000\u00a0€ Listenpreis");
    expect(rateOptions(100, "2025-07-01")[2]!.description).toBe("Ab 2019 angeschafft: Elektroauto bis 100.000\u00a0€ Listenpreis");
    expect(rateOptions(100, "").map((o) => o.description)).toEqual([
      "Verbrenner, Hybride ohne Begünstigung und jedes Auto, das vor 2019 angeschafft wurde",
      "Ab 2019 angeschafft: begünstigter Plug-in-Hybrid oder Elektroauto über der Preisgrenze",
      "Ab 2019 angeschafft: Elektroauto bis zur Preisgrenze",
    ]);
    expect(rateOptions(100, "").map((o) => o.label)).toEqual(["1 % (Vorschlag)", "0,5 %", "0,25 %"]);
  });
});

describe("Sperre von Art und Abschreibung als Select (#3148)", () => {
  const initial: AssetFormValues = {
    name: "Transporter",
    kind: "kfz",
    method: "degressiv",
    acquisitionDate: "2024-04-10",
    cost: 4_000_000,
    usefulLifeMonths: 72,
    degressiveRate: null,
    linearFromYear: null,
    memoValue: false,
    openingDate: "",
    openingBookValue: 0,
    kost1Id: null,
    disposalDate: null,
    disposalWithdrawal: null,
    privateUse: null,
    note: "",
  };
  const v = assetState(initial);
  const keep = () => undefined;
  const noError = () => undefined;
  /** Die Knöpfe mit role="combobox" im statischen HTML, je mit der Angabe, ob er gesperrt ist */
  const comboboxes = (html: string) => [...html.matchAll(/<button[^>]*role="combobox"[^>]*>/g)].map(([tag]) => /\sdisabled=""/.test(tag));

  it("Art: bei gesperrter Anlage (gebucht oder aus dem Beleg) gesperrt, sonst frei", () => {
    const basics = (locked: boolean) =>
      renderToStaticMarkup(createElement(AssetBasics, { v, set: keep, error: noError, chooseKind: keep, locked, costCenters: [], costCenterLocked: false }));
    expect(comboboxes(basics(true))).toEqual([true]);
    expect(comboboxes(basics(false))).toEqual([false]);
  });

  it("Abschreibung: gebucht gesperrt, bei der Beleg-Anlage vor der ersten AfA (lifeEditable) frei", () => {
    const depreciation = (locked: boolean, lifeEditable: boolean) =>
      renderToStaticMarkup(
        createElement(AssetDepreciation, {
          v,
          set: keep,
          error: noError,
          locked,
          lifeEditable,
          switchEditable: false,
          elektroOffered: true,
          showOpening: false,
          lifeMonths: 72,
        }),
      );
    expect(comboboxes(depreciation(true, false))).toEqual([true]);
    expect(comboboxes(depreciation(true, true))).toEqual([false]);
    expect(comboboxes(depreciation(false, true))).toEqual([false]);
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

  it("gebuchtes Fahrzeug mit Privatnutzung: Abschnitt bleibt, als Liste statt gesperrter Felder (#3161)", () => {
    expect(zeichne(privat, { booked: true, fromDocument: false })).toMatch(/<h3 id="asset-private-use">Privatnutzung<\/h3><dl class="facts">/);
  });

  it("Fahrzeug aus einem Beleg vor der ersten AfA ohne Privatnutzung: Abschnitt zum Ankreuzen, nicht gesperrt", () => {
    expect(zeichne(wagen, { booked: false, fromDocument: true })).toMatch(
      /<h3 id="asset-private-use">Privatnutzung<\/h3><fieldset class="stack fieldset-plain" style="gap:12px;"><div class="checkbox-hinted"><label class="checkbox"><input type="checkbox" aria-describedby="private-use-hint"\/>/,
    );
  });
});

describe("Hinweis am Satz beim Plug-in-Hybrid (#3132)", () => {
  it("nennt die Bedingung für 0,5 %, wo Haben sie vorschlägt, nicht beim Hybrid von vor 2019 und nicht bei anderen Antrieben", () => {
    expect(rateHint("hybrid", 50)).toBe("0,5 % nur bei höchstens 50 g CO₂/km oder genug elektrischer Reichweite, sonst stell 1 % ein.");
    expect(rateHint("hybrid", 100)).toBeUndefined();
    expect(rateHint("elektro", 50)).toBeUndefined();
  });
});

describe("Gebuchte Privatnutzung als Liste statt gesperrter Felder (#3161)", () => {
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
  // Listenpreis mit Cent: die Liste nennt ihn wie eingetragen, gerechnet wird mit 48.000 €
  const verbrenner: CarPrivateUse = { listPrice: 4_805_000, drive: "verbrenner", rate: 100, vat: true };
  const elektro: CarPrivateUse = { listPrice: 5_880_000, drive: "elektro", rate: 25, vat: true };
  // Ohne Vorsteuer beim Kauf (oder als Kleinunternehmer) speichert Haben die Privatnutzung ohne Umsatzsteuer
  const hybrid: CarPrivateUse = { listPrice: 4_500_000, drive: "hybrid", rate: 50, vat: false };

  // BMF vom 05.11.2021, Beispiel 1: Elektroauto von 2018, 25,4 kWh, 45.000 € Listenpreis (#3132)
  const zoe: AssetFormValues = { ...wagen, acquisitionDate: "2018-03-15" };
  const mitBatterie: CarPrivateUse = {
    listPrice: 4_500_000,
    drive: "elektro",
    rate: 100,
    vat: true,
    battery: { capacity: 25_400, firstRegistrationYear: 2018 },
  };

  /** Props wie auf der Seite einer Anlage (anlagen/$id.tsx) nach der ersten AfA-Buchung */
  function abschnitt(privateUse: CarPrivateUse, booked = true, kleinunternehmer = false, anlage = wagen): string {
    const html = renderToStaticMarkup(
      createElement(AssetForm, {
        initial: { ...anlage, privateUse },
        locked: booked,
        lifeEditable: !booked,
        switchEditable: false,
        privateUseLocked: booked,
        privateUseAvailable: true,
        elektroOffered: true,
        kleinunternehmer,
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
  const GRUND = "Lässt sich nicht mehr ändern, weil für die Anlage schon gebucht ist; gerechnet nach der Listenpreismethode (ohne Fahrtenbuch).";

  /** Name und Wert der Liste (`dl.facts`) im Abschnitt, als Text */
  function liste(html: string): [string, string][] {
    const dl = html.match(/<dl class="facts">(.*?)<\/dl>/s)?.[1];
    expect(dl, "Liste aus Name und Wert (dl.facts)").toBeDefined();
    return [...dl!.matchAll(/<dt>(.*?)<\/dt><dd(?: class="amount")?>(.*?)<\/dd>/gs)].map(([, name, wert]) => [text(name!), text(wert!)]);
  }

  it("Verbrenner: feste Eingaben und was Haben daraus je Monat bucht als Liste aus Name und Wert, darunter der Grund, ohne Bedienelemente", () => {
    const html = abschnitt(verbrenner);
    expect(html).not.toMatch(/<(input|select|textarea|button|fieldset)\b/);
    expect(liste(html)).toEqual([
      ["Bruttolistenpreis", "48.050,00 €"],
      ["Antrieb", "Verbrenner"],
      ["Satz je Monat", "1 %"],
      ["Entnahme je Monat", "480,00 €"],
      ["Bemessung je Monat", "384,00 €"],
      ["Umsatzsteuer je Monat", "72,96 €"],
    ]);
    // Unter der Liste der Grund, leise wie ein Hinweis
    expect(html).toMatch(
      new RegExp(
        `^<h3 id="asset-private-use">Privatnutzung</h3><dl class="facts">.*</dl><p class="small muted"[^>]*>${GRUND.replace(/[()]/g, "\\$&")}</p>$`,
        "s",
      ),
    );
    // Beträge mit gleich breiten Ziffern (DESIGN.md, Zahlen), auch der Listenpreis
    expect(html).toContain('<dt>Bruttolistenpreis</dt><dd class="amount">48.050,00\u00a0€</dd>');
    expect(html).toContain('<dt>Entnahme je Monat</dt><dd class="amount">480,00\u00a0€</dd>');
    expect(html).toContain('<dt>Bemessung je Monat</dt><dd class="amount">384,00\u00a0€</dd>');
    expect(html).toContain('<dt>Umsatzsteuer je Monat</dt><dd class="amount">72,96\u00a0€</dd>');
    // Ein Betrag je Zeile: `.amount` bricht nicht um, zwei Beträge in einem Wert ragten bei 320 px aus der Spalte
    expect([...html.matchAll(/<dd class="amount">(.*?)<\/dd>/g)].map(([, wert]) => wert)).toEqual(
      ["48.050,00", "480,00", "384,00", "72,96"].map((betrag) => `${betrag}\u00a0€`),
    );
  });

  it("Elektro mit 0,25 %: Umsatzsteuer vom vollen Listenpreis", () => {
    expect(liste(abschnitt(elektro))).toEqual([
      ["Bruttolistenpreis", "58.800,00 €"],
      ["Antrieb", "Elektro"],
      ["Satz je Monat", "0,25 %"],
      ["Entnahme je Monat", "147,00 €"],
      ["Bemessung je Monat", "470,40 €"],
      ["Umsatzsteuer je Monat", "89,38 €"],
    ]);
  });

  it("Plug-in-Hybrid mit 0,5 % ohne Umsatzsteuer", () => {
    expect(liste(abschnitt(hybrid))).toEqual([
      ["Bruttolistenpreis", "45.000,00 €"],
      ["Antrieb", CAR_DRIVES.hybrid],
      ["Satz je Monat", "0,5 %"],
      ["Entnahme je Monat", "225,00 €"],
      ["Umsatzsteuer je Monat", "keine"],
    ]);
  });

  it("Elektroauto von 2018 mit Batterieabschlag: Kapazität und Jahr der Erstzulassung als feste Eingaben, der Abschlag vor der Entnahme (#3132)", () => {
    const html = abschnitt(mitBatterie, true, false, zoe);
    expect(liste(html)).toEqual([
      ["Bruttolistenpreis", "45.000,00 €"],
      ["Antrieb", "Elektro"],
      ["Satz je Monat", "1 %"],
      ["Batteriekapazität", "25,4 kWh"],
      ["Jahr der Erstzulassung", "2018"],
      ["Batterieabschlag", "6.350,00 €"],
      ["Entnahme je Monat", "386,00 €"],
      ["Bemessung je Monat", "360,00 €"],
      ["Umsatzsteuer je Monat", "68,40 €"],
    ]);
    expect([...html.matchAll(/<dd class="amount">(.*?)<\/dd>/g)].map(([, wert]) => wert)).toEqual(
      ["45.000,00", "6.350,00", "386,00", "360,00", "68,40"].map((betrag) => `${betrag}\u00a0€`),
    );
  });

  it("ohne gespeicherte Kapazität keine Zeilen zur Batterie, auch wo der Abschlag gälte (#3132)", () => {
    const { battery: _, ...ohne } = mitBatterie;
    expect(liste(abschnitt(ohne, true, false, zoe)).map(([name]) => name)).toEqual([
      "Bruttolistenpreis",
      "Antrieb",
      "Satz je Monat",
      "Entnahme je Monat",
      "Bemessung je Monat",
      "Umsatzsteuer je Monat",
    ]);
  });

  it("nach dem Wechsel zur Kleinunternehmerregelung keine Umsatzsteuer, auch wenn sie eingetragen ist (privateUseForYear)", () => {
    expect(liste(abschnitt(elektro, true, true))).toEqual([
      ["Bruttolistenpreis", "58.800,00 €"],
      ["Antrieb", "Elektro"],
      ["Satz je Monat", "0,25 %"],
      ["Entnahme je Monat", "147,00 €"],
      ["Umsatzsteuer je Monat", "keine, als Kleinunternehmer"],
    ]);
  });

  it("ohne Umsatzsteuer auf die Privatnutzung kein Zusatz als Kleinunternehmer", () => {
    expect(liste(abschnitt(hybrid, true, true))).toEqual(liste(abschnitt(hybrid)));
    expect(liste(abschnitt(hybrid, true, true)).at(-1)).toEqual(["Umsatzsteuer je Monat", "keine"]);
  });

  it("ungebucht bleiben die Felder wie bisher, ohne die Liste", () => {
    const html = abschnitt(elektro, false);
    expect(html).toMatch(/<input type="checkbox" checked=""[^>]*\/>Auch privat genutzt/);
    expect(html).toContain("Bruttolistenpreis (€)");
    expect(html).not.toContain('<dl class="facts">');
    expect(text(html)).not.toContain(GRUND);
  });

  it("Speichern einer gebuchten Anlage schickt dieselbe Privatnutzung mit, wie sie gespeichert ist (samePrivateUse am Server)", () => {
    for (const [anlage, privateUse] of [
      [wagen, verbrenner],
      [wagen, elektro],
      [wagen, hybrid],
      [zoe, mitBatterie],
    ] as const) {
      const stand = { ...assetState({ ...anlage, privateUse }), name: "Firmenwagen neu", note: "Winterreifen" };
      expect(readAsset(stand, true, true).values?.privateUse).toEqual(privateUse);
    }
  });
});
