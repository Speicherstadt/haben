import { describe, expect, it } from "vitest";
import { positionenAusSaetzen } from "./beleg-positionen.ts";
import {
  dauerbelegAlsPositionen,
  dauerbelegFaellig,
  dauerbelegPeriode,
  dauerbelegPositionen,
  dauerbelegProbleme,
  dauerbelegSummen,
  faelligeTermine,
  folgeTermin,
  KLEINBETRAG_AUFTEILUNG,
  KLEINBETRAG_HINWEIS,
  terminAbStichtag,
  VORSTEUER_HINWEIS,
  vorschauTermine,
} from "./dauerbeleg.ts";

const monatlich = (nextDate: string, anchorDay = Number(nextDate.slice(8, 10)), endDate: string | null = null) => ({
  nextDate,
  recurrence: "P1M" as const,
  anchorDay,
  endDate,
});

describe("Dauerbelege: Positionen (#1975)", () => {
  it("Zeilen mit eigener Kategorie sind die Positionen, die der Beleg bekommt", () => {
    expect(
      dauerbelegPositionen({
        category: "telefon",
        amounts: [
          { taxRate: 1900, net: 4_000, tax: 760, category: "telefon", description: "Telefon" },
          { taxRate: 1900, net: 1_000, tax: 190, category: "privatentnahme", description: "25 % privat" },
        ],
      }),
    ).toEqual([
      { category: "telefon", description: "Telefon", taxRate: 1900, net: 4_000, tax: 760 },
      { category: "privatentnahme", description: "25 % privat", taxRate: 1900, net: 1_000, tax: 190 },
    ]);
  });

  it("ohne Betrag: ein Satz ohne Betrag und eine leere Entnahme fallen weg, die Zeile, auf die eine Entnahme verweist, bleibt", () => {
    expect(
      dauerbelegPositionen({
        category: "telefon",
        amounts: [
          { taxRate: 1900, net: 0, tax: 0, category: "telefon", key: "k1" },
          { taxRate: 1900, net: 1_000, tax: 190, category: "privatentnahme", key: "k2", parentKey: "k1" },
          { taxRate: 700, net: 0, tax: 0, category: "telefon" },
          { taxRate: 0, net: 500, tax: 0, category: "telefon" },
          { taxRate: 0, net: 0, tax: 0, category: "privatentnahme" },
        ],
      }).map((p) => [p.category, p.taxRate, p.net, p.tax, p.parentId]),
    ).toEqual([
      ["telefon", 1900, 0, 0, undefined],
      ["privatentnahme", 1900, 1_000, 190, 1],
      ["telefon", 0, 500, 0, undefined],
    ]);
  });

  it("eine Zeile ohne Betrag ohne Verweis fällt weg, auch neben einer Zeile mit Betrag desselben Satzes (wie bisher der Lauf)", () => {
    // Sonst bekäme der Beleg eine Position ohne Betrag und ließe sich nicht buchen („Jede Zeile der Aufteilung braucht einen Nettobetrag“)
    const positionen = (amounts: Parameters<typeof dauerbelegPositionen>[0]["amounts"]) =>
      dauerbelegPositionen({ category: "telefon", amounts }).map((p) => [p.category, p.net, p.tax]);
    expect(
      positionen([
        { taxRate: 1900, net: 10_000, tax: 1_900, category: "telefon", description: "Telefon" },
        { taxRate: 1900, net: 0, tax: 0, category: "internet", description: "Internet" },
      ]),
    ).toEqual([["telefon", 10_000, 1_900]]);
    expect(
      positionen([
        { taxRate: 1900, net: 0, tax: 0, category: "telefon" },
        { taxRate: 1900, net: 1_000, tax: 190, category: "privatentnahme" },
      ]),
    ).toEqual([["privatentnahme", 1_000, 190]]);
  });

  it("eine Zeile ohne eigene Kategorie trägt die der Vorlage, auch mit category null", () => {
    expect(dauerbelegPositionen({ category: "internet", amounts: [{ taxRate: 1900, net: 100, tax: 19, category: null }] })[0]!.category).toBe("internet");
  });

  it("eine Entnahmezeile braucht eine betriebliche Position, eine unbekannte Kategorie wird abgewiesen", () => {
    const vorlage = { nextDate: "2026-12-01", endDate: null, category: "telefon", taxShown: true, kleinbetrag: false };
    expect(dauerbelegProbleme({ ...vorlage, amounts: [{ taxRate: 1900, net: 1_000, tax: 190, category: "privatentnahme" }] })).toContain(
      "Eine Entnahmezeile braucht mindestens eine betriebliche Position.",
    );
    expect(dauerbelegProbleme({ ...vorlage, amounts: [{ taxRate: 1900, net: 1_000, tax: 190, category: "anlage" }] })).toContain(
      "Eine Position der Vorlage hat eine Kategorie, die es als Dauerbeleg nicht gibt.",
    );
  });
});

/*
 * Umstellung der Vorlagen aus der Zeit vor den Positionen (#1975): Zeilen ohne Kategorie, Privatanteil in Prozent. So legte
 * der Lauf bis zur Umstellung die Positionen an: die Sätze mit Betrag, den höchsten zuerst, je Satz mit der Kategorie der
 * Vorlage und dem Privatanteil als Entnahme (positionenAusSaetzen); eine Entnahme ohne Betrag fiel weg.
 */
function bisherigerLauf(vorlage: { category: "telefon"; privateShare: number; amounts: { taxRate: 1900 | 700 | 0; net: number; tax: number }[] }) {
  const saetze = vorlage.amounts.filter((a) => a.net !== 0 || a.tax !== 0).sort((a, b) => b.taxRate - a.taxRate);
  return positionenAusSaetzen(vorlage.category, vorlage.privateShare, saetze)
    .filter((p) => p.category !== "privatentnahme" || p.net !== 0 || p.tax !== 0)
    .map(({ category, taxRate, net, tax, parentId }) => ({ category, description: "", taxRate, net, tax, ...(parentId ? { parentId } : {}) }));
}

/** Schlüssel k1, k2, … statt UUIDs, damit die Erwartung lesbar bleibt */
function schluessel() {
  let n = 0;
  return () => `k${++n}`;
}

describe("Dauerbelege: Umstellung auf Positionen (#1975)", () => {
  it("40 % privat: jede Zeile bekommt die Kategorie, die Entnahme je Satz kommt als Zeile dazu und verweist auf ihre Zeile", () => {
    const amounts = dauerbelegAlsPositionen(
      {
        category: "telefon",
        privateShare: 40,
        amounts: [
          { taxRate: 700, net: 1_000, tax: 70 },
          { taxRate: 1900, net: 4_213, tax: 800 },
        ],
      },
      schluessel(),
    )!;
    // Gegenrechnung: 42,13 € × 40 % = 16,85 €, 8,00 € × 40 % = 3,20 €; 10,00 € × 40 % = 4,00 €, 0,70 € × 40 % = 0,28 €
    expect(amounts).toEqual([
      { taxRate: 1900, net: 2_528, tax: 480, category: "telefon", description: "", key: "k1" },
      { taxRate: 1900, net: 1_685, tax: 320, category: "privatentnahme", description: "", key: "k2", parentKey: "k1" },
      { taxRate: 700, net: 600, tax: 42, category: "telefon", description: "", key: "k3" },
      { taxRate: 700, net: 400, tax: 28, category: "privatentnahme", description: "", key: "k4", parentKey: "k3" },
    ]);
    // Der Lauf macht daraus den Platz der Position, wie am Beleg (parentId)
    expect(dauerbelegPositionen({ category: "telefon", amounts }).map((p) => p.parentId)).toEqual([undefined, 1, undefined, 3]);
    expect(dauerbelegProbleme({ nextDate: "2026-12-01", endDate: null, category: "telefon", taxShown: true, kleinbetrag: false, amounts })).toEqual([]);
  });

  it("rundet die Entnahme einer umgestellten Vorlage vom Brutto, ihre Steuer als Anteil an der Steuer (#1975, B2)", () => {
    // 10,02 € + 1,90 € zu 25 %: 2,98 € privat, davon 0,48 € Steuer (47,5 aufgerundet) und 2,50 € netto. Netto und Steuer
    // je für sich gerundet wären es 2,51 € + 0,48 € = 2,99 €; die Vorsteuer bleibt bei beiden 1,42 €
    const zeilen = dauerbelegAlsPositionen({ category: "telefon", privateShare: 25, amounts: [{ taxRate: 1900, net: 1_002, tax: 190 }] }, schluessel())!;
    expect(zeilen.map((z) => [z.category, z.net, z.tax])).toEqual([
      ["telefon", 752, 142],
      ["privatentnahme", 250, 48],
    ]);
  });

  it("eine Vorlage mit Positionen bleibt, wie sie ist; category null gilt als Zeile ohne Kategorie", () => {
    expect(
      dauerbelegAlsPositionen({ category: "telefon", privateShare: 25, amounts: [{ taxRate: 1900, net: 100, tax: 19, category: "telefon" }] }, schluessel()),
    ).toBeNull();
    expect(
      dauerbelegAlsPositionen({ category: "telefon", privateShare: 25, amounts: [{ taxRate: 1900, net: 100, tax: 19, category: null }] }, schluessel()),
    ).toEqual([
      { taxRate: 1900, net: 75, tax: 14, category: "telefon", description: "", key: "k1" },
      { taxRate: 1900, net: 25, tax: 5, category: "privatentnahme", description: "", key: "k2", parentKey: "k1" },
    ]);
  });

  it("eine Nullzeile mit Kategorie zählt nicht: der Prozentwert galt, wie im bisherigen Lauf", () => {
    const vorlage = {
      category: "telefon" as const,
      privateShare: 40,
      amounts: [
        { taxRate: 1900 as const, net: 10_000, tax: 1_900 },
        { taxRate: 700 as const, net: 0, tax: 0, category: "telefon" as const },
      ],
    };
    expect(
      dauerbelegPositionen({ category: "telefon", amounts: dauerbelegAlsPositionen(vorlage, schluessel())! }).map((p) => [p.category, p.net, p.tax]),
    ).toEqual([
      ["telefon", 6_000, 1_140],
      ["privatentnahme", 4_000, 760],
    ]);
  });

  it("ein Schlüssel an einer Zeile heißt umgestellt, auch mit unbekannter Kategorie und Zeilen ohne Kategorie", () => {
    const einmal = dauerbelegAlsPositionen({ category: "gibt-es-nicht", privateShare: 0, amounts: [{ taxRate: 1900, net: 100, tax: 19 }] }, schluessel())!;
    expect(einmal).toEqual([{ taxRate: 1900, net: 100, tax: 19, category: null, description: "", key: "k1" }]);
    expect(dauerbelegAlsPositionen({ category: "gibt-es-nicht", privateShare: 0, amounts: einmal }, schluessel())).toBeNull();
  });

  it("Kleinbetragsrechnung: aufgeteilt wird der Endbetrag je Satz, die Entnahme teilt den Satz mit ihrer Zeile (§ 35 Abs. 1 UStDV)", () => {
    // 39,99 € zu 19 %, 20 % privat: 26,89 € + 5,10 € und 6,72 € + 1,28 €; je Zeile aufgeteilt wären es 5,11 € und 1,27 €
    const amounts = dauerbelegAlsPositionen({ category: "telefon", privateShare: 20, amounts: [{ taxRate: 1900, net: 3_361, tax: 638 }] }, schluessel())!;
    expect(amounts.map((a) => [a.net, a.tax])).toEqual([
      [2_689, 510],
      [672, 128],
    ]);
    const vorlage = { nextDate: "2026-12-01", endDate: null, category: "telefon", taxShown: false, kleinbetrag: true };
    expect(dauerbelegProbleme({ ...vorlage, amounts })).toEqual([]);
    expect(dauerbelegProbleme({ ...vorlage, amounts: [{ taxRate: 1900, net: 3_362, tax: 637 }] })).toEqual([KLEINBETRAG_AUFTEILUNG]);
  });

  it("Kleinbetragsrechnung: je Zeile aufgeteilt geht auch, wie vor der Umstellung (Formular nach einer Änderung, Zeilen mit eigener Kategorie)", () => {
    const vorlage = { nextDate: "2026-12-01", endDate: null, category: "telefon", taxShown: false, kleinbetrag: true };
    const zeile = (net: number, tax: number, category: "telefon" | "privatentnahme") => ({ taxRate: 1900 as const, net, tax, category });
    // 31,99 € und 8,00 € je für sich: 5,11 € + 1,28 € = 6,39 €, der Satz zusammen (39,99 €) ergäbe 6,38 €
    expect(dauerbelegProbleme({ ...vorlage, amounts: [zeile(2_688, 511, "telefon"), zeile(672, 128, "privatentnahme")] })).toEqual([]);
    // Weder je Zeile noch je Satz: abgewiesen
    expect(dauerbelegProbleme({ ...vorlage, amounts: [zeile(2_689, 510, "telefon"), zeile(671, 129, "privatentnahme")] })).toEqual([KLEINBETRAG_AUFTEILUNG]);
  });

  it("unbekannte Kategorie der Vorlage: die Positionen bleiben ohne Kategorie, wie der Lauf sie anlegte", () => {
    const amounts = dauerbelegAlsPositionen({ category: "gibt-es-nicht", privateShare: 50, amounts: [{ taxRate: 1900, net: 100, tax: 19 }] }, schluessel())!;
    expect(dauerbelegPositionen({ category: "gibt-es-nicht", amounts }).map((p) => p.category)).toEqual([null, "privatentnahme"]);
  });

  it("unbekannte Kategorie ohne jeden Betrag: nichts umzustellen, die Zeilen bleiben", () => {
    const amounts = [
      { taxRate: 1900 as const, net: 0, tax: 0 },
      { taxRate: 700 as const, net: 0, tax: 0 },
    ];
    expect(dauerbelegAlsPositionen({ category: "gibt-es-nicht", privateShare: 50, amounts }, schluessel())).toBeNull();
  });

  it("ohne jeden Betrag: eine Position ohne Betrag mit der Kategorie, wie bisher", () => {
    const vorlage = { category: "telefon" as const, privateShare: 30, amounts: [{ taxRate: 700 as const, net: 0, tax: 0 }] };
    expect(dauerbelegPositionen({ category: "telefon", amounts: dauerbelegAlsPositionen(vorlage, schluessel())! })).toEqual(bisherigerLauf(vorlage));
    expect(bisherigerLauf(vorlage)).toEqual([{ category: "telefon", description: "", taxRate: 1900, net: 0, tax: 0 }]);
  });

  it("der Lauf legt danach dieselben Positionen samt Verweis an wie vorher: 3.000 zufällige Vorlagen, 0 bis 100 %", () => {
    let seed = 1975;
    const zufall = (bis: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % (bis + 1);
    };
    const betrag = () => [0, 1, 2, 3, 99, 4_213, 99_999][zufall(6)]! + (zufall(1) ? zufall(5_000) : 0);
    for (let i = 0; i < 3_000; i++) {
      const saetze = ([1900, 700, 0] as const).filter(() => zufall(2) > 0);
      const amounts = saetze.map((taxRate) => ({ taxRate, net: zufall(5) === 0 ? 0 : betrag(), tax: taxRate === 0 || zufall(5) === 0 ? 0 : betrag() }));
      const vorlage = { category: "telefon" as const, privateShare: [0, 1, 25, 33, 40, 50, 99, 100][zufall(7)]!, amounts: amounts.sort(() => zufall(1) - 0.5) };
      const umgestellt = dauerbelegAlsPositionen(vorlage, schluessel())!;
      expect(dauerbelegPositionen({ category: "telefon", amounts: umgestellt })).toEqual(bisherigerLauf(vorlage));
      // Nach der Umstellung findet die Umstellung nichts mehr
      expect(dauerbelegAlsPositionen({ ...vorlage, privateShare: 0, amounts: umgestellt }, schluessel())).toBeNull();
      // Summen der Vorlage und damit Netto, Steuer und Brutto des Belegs bleiben
      expect(dauerbelegSummen(umgestellt)).toEqual(dauerbelegSummen(vorlage.amounts));
    }
  });
});

describe("Dauerbelege: Verweis des Privatanteils in der Vorlage (#1975)", () => {
  const vorlage = { nextDate: "2026-12-01", endDate: null, category: "telefon", taxShown: true, kleinbetrag: false };
  const telefon = { taxRate: 1900 as const, net: 3_000, tax: 570, category: "telefon" as const, key: "a" };
  const entnahme = { taxRate: 1900 as const, net: 1_000, tax: 190, category: "privatentnahme" as const, key: "b", parentKey: "a" };

  it("zeigt auf eine vorhandene Zeile, die selbst keine Entnahme ist, mit demselben Satz", () => {
    const probleme = (amounts: Parameters<typeof dauerbelegProbleme>[0]["amounts"]) => dauerbelegProbleme({ ...vorlage, amounts });
    expect(probleme([telefon, entnahme])).toEqual([]);
    // Zeilen verschoben: der Verweis hängt am Schlüssel, nicht am Platz
    expect(probleme([entnahme, telefon])).toEqual([]);
    expect(probleme([telefon, { ...entnahme, parentKey: "gibt-es-nicht" }])).toEqual([
      "Position 2: Der Privatanteil verweist auf keine andere Position dieser Vorlage",
    ]);
    expect(probleme([telefon, { ...entnahme, taxRate: 700 }])).toEqual(["Position 2: Ein Privatanteil hat den Steuersatz seiner Position"]);
    expect(probleme([telefon, entnahme, { ...entnahme, key: "c", parentKey: "b" }])).toContain(
      "Position 3: Ein Privatanteil gehört zu einer Position, die selbst keine Entnahme ist",
    );
    expect(
      probleme([
        { ...telefon, parentKey: "b" },
        { ...entnahme, parentKey: null },
      ]),
    ).toContain("Position 1: Nur eine Privatentnahme kann zu einer anderen Position gehören");
    expect(probleme([telefon, { ...entnahme, key: "a" }])).toEqual(["Jede Position der Vorlage braucht einen eigenen Schlüssel."]);
  });

  it("ohne Verweis bleibt eine Entnahme gültig; der Lauf setzt dann keinen Platz", () => {
    const ohne = { ...entnahme, parentKey: undefined };
    expect(dauerbelegProbleme({ ...vorlage, amounts: [telefon, ohne] })).toEqual([]);
    expect(dauerbelegPositionen({ category: "telefon", amounts: [telefon, ohne] }).map((p) => p.parentId)).toEqual([undefined, undefined]);
  });
});

describe("Dauerbelege: Termine", () => {
  it("Monatsende: der 31. wird im Februar zum 28. und springt danach zurück", () => {
    expect(vorschauTermine(monatlich("2026-01-31"), 4)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
  });

  it("Schaltjahr: 29. Februar 2028, im Folgejahr der 28., 2032 wieder der 29.", () => {
    expect(vorschauTermine(monatlich("2028-01-31"), 3)).toEqual(["2028-01-31", "2028-02-29", "2028-03-31"]);
    const jaehrlich = { nextDate: "2028-02-29", recurrence: "P1Y" as const, anchorDay: 29, endDate: null };
    expect(vorschauTermine(jaehrlich, 5)).toEqual(["2028-02-29", "2029-02-28", "2030-02-28", "2031-02-28", "2032-02-29"]);
  });

  it("vierteljährlich und halbjährlich vom Monatsende", () => {
    const quartal = { nextDate: "2026-11-30", recurrence: "P3M" as const, anchorDay: 30, endDate: null };
    expect(vorschauTermine(quartal, 3)).toEqual(["2026-11-30", "2027-02-28", "2027-05-30"]);
    const halbjahr = { nextDate: "2026-08-31", recurrence: "P6M" as const, anchorDay: 31, endDate: null };
    expect(vorschauTermine(halbjahr, 3)).toEqual(["2026-08-31", "2027-02-28", "2027-08-31"]);
  });

  it("holt verpasste Termine nach, aber nicht über das Ende hinaus", () => {
    expect(faelligeTermine(monatlich("2026-08-01"), "2026-11-05")).toEqual(["2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01"]);
    expect(faelligeTermine(monatlich("2026-08-01", 1, "2026-09-30"), "2026-11-05")).toEqual(["2026-08-01", "2026-09-01"]);
    expect(faelligeTermine(monatlich("2026-12-01"), "2026-11-05")).toEqual([]);
    // Am Tag des Termins ist er fällig
    expect(faelligeTermine(monatlich("2026-11-05"), "2026-11-05")).toEqual(["2026-11-05"]);
  });

  it("Vorschau endet am Enddatum", () => {
    expect(vorschauTermine(monatlich("2026-11-01", 1, "2027-01-15"), 12)).toEqual(["2026-11-01", "2026-12-01", "2027-01-01"]);
  });

  it("Folgetermin über den Jahreswechsel", () => {
    expect(folgeTermin("2026-12-31", { recurrence: "P1M", anchorDay: 31 })).toBe("2027-01-31");
    expect(folgeTermin("2026-11-15", { recurrence: "P1Y", anchorDay: 15 })).toBe("2027-11-15");
  });

  it("nach einer Pause: erster Termin am oder nach dem Stichtag", () => {
    expect(terminAbStichtag(monatlich("2026-06-01"), "2026-11-05")).toBe("2026-12-01");
    expect(terminAbStichtag(monatlich("2026-06-01"), "2026-11-01")).toBe("2026-11-01");
    expect(terminAbStichtag(monatlich("2027-01-01"), "2026-11-05")).toBe("2027-01-01");
    expect(terminAbStichtag(monatlich("2026-01-31"), "2026-02-10")).toBe("2026-02-28");
  });

  it("Periode ist der Monatserste, unabhängig vom Tag", () => {
    expect(dauerbelegPeriode("2026-11-03", "P1M")).toBe("2026-11-01");
    expect(dauerbelegPeriode("2028-02-29", "P1Y")).toBe("2028-02-01");
  });

  it("bei Wochen ist die Periode der Termin selbst, damit mehrere Belege im Monat entstehen (#1691)", () => {
    expect(dauerbelegPeriode("2026-11-03", "P1W")).toBe("2026-11-03");
    const woechentlich = { nextDate: "2026-11-23", recurrence: "P1W" as const, anchorDay: 23, endDate: null };
    const termine = faelligeTermine(woechentlich, "2027-01-04");
    expect(termine).toEqual(["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04"]);
    expect(new Set(termine.map((t) => dauerbelegPeriode(t, "P1W"))).size).toBe(termine.length);
    expect(folgeTermin("2026-12-28", { recurrence: "P2W", anchorDay: 28 })).toBe("2027-01-11");
    expect(vorschauTermine({ nextDate: "2026-12-14", recurrence: "P4W", anchorDay: 14, endDate: null }, 3)).toEqual(["2026-12-14", "2027-01-11", "2027-02-08"]);
    expect(terminAbStichtag({ nextDate: "2026-11-02", recurrence: "P2W", anchorDay: 2 }, "2026-11-20")).toBe("2026-11-30");
  });

  it("alle 2 Monate am Ankertag", () => {
    expect(vorschauTermine({ nextDate: "2026-12-31", recurrence: "P2M", anchorDay: 31, endDate: null }, 3)).toEqual(["2026-12-31", "2027-02-28", "2027-04-30"]);
  });

  it("Fälligkeit: Termin plus Tage, über Monats- und Jahresgrenzen", () => {
    expect(dauerbelegFaellig("2026-11-01", 0)).toBe("2026-11-01");
    expect(dauerbelegFaellig("2026-11-01", 3)).toBe("2026-11-04");
    expect(dauerbelegFaellig("2026-12-30", 3)).toBe("2027-01-02");
    expect(dauerbelegFaellig("2028-02-28", 1)).toBe("2028-02-29");
  });
});

describe("Dauerbelege: Prüfung der Vorlage", () => {
  const vorlage = {
    nextDate: "2026-12-01",
    endDate: null,
    category: "sonstiges",
    amounts: [{ taxRate: 1900, net: 100000, tax: 19000 }],
    taxShown: true,
    kleinbetrag: false,
  };

  it("Kleinbetragsrechnung (#1101): Endbetrag mit Steuersatz bis 250 € je Termin, Haben teilt ihn auf (§ 33, § 35 Abs. 1 UStDV)", () => {
    const klein = { ...vorlage, taxShown: false, kleinbetrag: true };
    // 11,90 € zu 19 % → 10,00 € + 1,90 €
    expect(dauerbelegProbleme({ ...klein, amounts: [{ taxRate: 1900, net: 1000, tax: 190 }] })).toEqual([]);
    // Genau 250,00 € brutto ist erlaubt, ein Cent mehr nicht; die Grenze gilt für den Termin, über alle Sätze
    expect(dauerbelegProbleme({ ...klein, amounts: [{ taxRate: 1900, net: 21008, tax: 3992 }] })).toEqual([]);
    expect(dauerbelegProbleme({ ...klein, amounts: [{ taxRate: 1900, net: 21009, tax: 3992 }] })).toEqual([KLEINBETRAG_HINWEIS]);
    expect(
      dauerbelegProbleme({
        ...klein,
        amounts: [
          { taxRate: 1900, net: 16807, tax: 3193 },
          { taxRate: 700, net: 4674, tax: 327 },
        ],
      }),
    ).toEqual([KLEINBETRAG_HINWEIS]);
    // Netto und Steuer müssen die Aufteilung des Endbetrags sein, nicht frei gewählt
    expect(dauerbelegProbleme({ ...klein, amounts: [{ taxRate: 1900, net: 1100, tax: 90 }] })).toEqual([KLEINBETRAG_AUFTEILUNG]);
    // Nur eins von beidem: Steuerausweis oder Kleinbetragsrechnung
    expect(dauerbelegProbleme({ ...klein, taxShown: true, amounts: [{ taxRate: 1900, net: 1000, tax: 190 }] })).toEqual([
      "Entweder weist das Dokument die Steuer aus, oder es ist eine Kleinbetragsrechnung.",
    ]);
  });

  it("Vorsteuer nur mit Dokument mit Steuerausweis", () => {
    expect(dauerbelegProbleme(vorlage)).toEqual([]);
    expect(dauerbelegProbleme({ ...vorlage, taxShown: false })).toEqual([VORSTEUER_HINWEIS]);
    // Ohne Steuerausweis mit 0 %: in Ordnung (Wohnraummiete, Versicherung)
    expect(dauerbelegProbleme({ ...vorlage, taxShown: false, amounts: [{ taxRate: 0, net: 85000, tax: 0 }] })).toEqual([]);
  });

  it("Ende vor dem Termin, Anlagegut, leere Beträge, Gutschrift, Satz doppelt", () => {
    expect(dauerbelegProbleme({ ...vorlage, endDate: "2026-11-30" })).toContain("Das Ende liegt vor dem nächsten Termin.");
    expect(dauerbelegProbleme({ ...vorlage, category: "anlage" })[0]).toMatch(/Anlagegüter/);
    expect(dauerbelegProbleme({ ...vorlage, amounts: [] })).toContain("Beträge fehlen.");
    expect(dauerbelegProbleme({ ...vorlage, amounts: [{ taxRate: 1900, net: -100, tax: -19 }] })[0]).toMatch(/Gutschriften/);
    expect(
      dauerbelegProbleme({
        ...vorlage,
        amounts: [
          { taxRate: 1900, net: 1, tax: 0 },
          { taxRate: 1900, net: 2, tax: 0 },
        ],
      }),
    ).toContain("Jeder Steuersatz nur einmal je Kategorie.");
    // Eine Entnahmezeile steht neben der betrieblichen Zeile mit demselben Satz (#1975)
    expect(
      dauerbelegProbleme({
        ...vorlage,
        amounts: [
          { taxRate: 1900, net: 4_000, tax: 760, category: "telefon" },
          { taxRate: 1900, net: 1_000, tax: 190, category: "privatentnahme" },
        ],
      }),
    ).toEqual([]);
  });

  it("Summen", () => {
    expect(
      dauerbelegSummen([
        { taxRate: 1900, net: 100000, tax: 19000 },
        { taxRate: 0, net: 5000, tax: 0 },
      ]),
    ).toEqual({ net: 105000, tax: 19000, gross: 124000 });
  });
});
