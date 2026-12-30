import { describe, expect, it, vi } from "vitest";

// Die beiden Arten brauchen nichts aus den Modulen mit Datenbank, die fristen-arten.ts für die anderen Arten lädt
vi.mock("../stammdaten/index.ts", () => ({}));
vi.mock("../ausschuettung/index.ts", () => ({}));
vi.mock("../lohn/index.ts", () => ({}));
vi.mock("../umsatzsteuer/index.ts", () => ({}));
vi.mock("../sv-meldungen/index.ts", () => ({}));

import { erklaerungFristen, hinterlegungFristen, vorauszahlungFristen, type Kontext } from "./fristen-arten.ts";

/*
 * Erklärungen und Vorauszahlungen je Rechtsform, ohne Datenbank: Die GbR gibt eine Anlage EÜR ab, aber keine
 * Einkommensteuererklärung und zahlt keine Einkommensteuer-Vorauszahlungen; ihr Gewinn wird gesondert und einheitlich
 * festgestellt (§ 180 Abs. 1 Satz 1 Nr. 2 Buchst. a AO). Persönliche Angaben einer Ansprechperson ändern daran nichts.
 */

const PERSON = { a: { vorname: "Max", name: "Muster" } };

function kontext(rechtsform: "einzelunternehmen" | "ek" | "gbr" | "gmbh" | "ug"): Kontext {
  return {
    today: "2026-03-01",
    bis: "2027-03-01",
    start: "2025-01",
    bundesland: "BY",
    company: { rechtsform, taxpayer: PERSON, wirtschaftsjahrBeginn: 1, ersteVoranmeldung: null, ersteJahreserklaerung: null } as unknown as Kontext["company"],
    relevant: () => true,
    kleinunternehmerAm: () => false,
    selbstGeschuldet: { imZeitraum: () => false, imJahr: () => false },
  };
}

const arten = (fristen: { id: string }[]) => [...new Set(fristen.map((f) => f.id.replace(/-\d{4}$/, "")))];

describe("Fristen der Erklärungen je Rechtsform", () => {
  it("GbR: Umsatzsteuer und Anlage EÜR, keine Einkommensteuer", () => {
    expect(arten(erklaerungFristen(kontext("gbr"), []))).toEqual(["ust", "euer"]);
  });

  it("gewerbliche GbR mit GewSt-Vermerk und noch offener EÜR", () => {
    const c = kontext("gbr");
    const fristen = erklaerungFristen({ ...c, company: { ...c.company, einkunftsart: "gewerbe" } }, [{ form: "gewst", year: 2025 }]);
    expect(fristen.find((f) => f.id === "gewst-2025")?.status).toBe("erledigt");
    expect(fristen.find((f) => f.id === "euer-2025")?.status).toBe("offen");
  });

  // Die Einkommensteuererklärung gibt man in Mein ELSTER ab; ohne Vermerk in Haben bliebe ihre Frist offen (#2739)
  it("Einzelunternehmen mit persönlichen Angaben: EÜR, ohne Einkommensteuer", () => {
    expect(arten(erklaerungFristen(kontext("einzelunternehmen"), []))).toEqual(["ust", "euer"]);
  });
  it("e.K. behält die EÜR ohne Körperschaftsteuer", () => {
    expect(arten(erklaerungFristen(kontext("ek"), []))).toEqual(["ust", "euer"]);
  });

  it("GmbH: Körperschaft- und Gewerbesteuer und E-Bilanz", () => {
    expect(arten(erklaerungFristen(kontext("gmbh"), []))).toEqual(["ust", "kst", "gewst", "ebilanz"]);
  });

  it("GmbH mit Wirtschaftsjahr ab Oktober, erste Buchung im Oktober 2024: Erklärungen zum Gewinn erst für 2025 (#2880)", () => {
    const c = kontext("gmbh");
    const ids = (wirtschaftsjahrBeginn: number) =>
      erklaerungFristen({ ...c, start: "2024-10", company: { ...c.company, wirtschaftsjahrBeginn } }, []).map((f) => f.id);
    expect(ids(10).filter((id) => id.endsWith("2024"))).toEqual(["ust-2024"]);
    expect(ids(10).filter((id) => id.endsWith("2025"))).toEqual(["ust-2025", "kst-2025", "gewst-2025", "ebilanz-2025"]);
    expect(ids(1).filter((id) => id.endsWith("2024"))).toEqual(["ust-2024", "kst-2024", "gewst-2024", "ebilanz-2024"]);
  });

  it("GmbH mit Wirtschaftsjahr ab Oktober: Ob das Jahr der ersten Erklärung aus Haben schon ein Wirtschaftsjahr hat, sagt das Gründungsdatum (#3662)", () => {
    const c = kontext("gmbh");
    const ids = (ersteJahreserklaerung: number, foundedOn: string | null) =>
      erklaerungFristen({ ...c, start: "2024-10", company: { ...c.company, wirtschaftsjahrBeginn: 10, ersteJahreserklaerung, foundedOn } }, []).map(
        (f) => f.id,
      );
    const alle = (jahr: number) => [`ust-${jahr}`, `kst-${jahr}`, `gewst-${jahr}`, `ebilanz-${jahr}`];
    // Mit der ersten Buchung gegründet: Das erste Wirtschaftsjahr endet 2025
    expect(ids(2024, "2024-10-01").filter((id) => id.endsWith("2024"))).toEqual(["ust-2024"]);
    expect(ids(2024, "2024-10-01").filter((id) => id.endsWith("2025"))).toEqual(alle(2025));
    // Umzug ohne Vorjahre: Das Wirtschaftsjahr bis September 2024 gab es, seine Erklärungen sind ausdrücklich gewollt
    expect(ids(2024, "2010-05-01").filter((id) => id.endsWith("2024"))).toEqual(alle(2024));
    expect(ids(2024, null).filter((id) => id.endsWith("2024"))).toEqual(alle(2024));
    expect(ids(2023, null).filter((id) => id.endsWith("2023"))).toEqual(alle(2023));
    expect(ids(2025, null)[0]).toBe("ust-2025");
  });

  it.each(["einzelunternehmen", "gbr", "gmbh"] as const)(
    "Kosten vor dem Gründungsdatum (%s): die Angabe 2024 zeigt 2024 wie ohne Angabe (#3662)",
    (rechtsform) => {
      const c = kontext(rechtsform);
      const ids = (ersteJahreserklaerung: number | null) =>
        erklaerungFristen({ ...c, start: "2024-11", company: { ...c.company, ersteJahreserklaerung, foundedOn: "2025-01-15" } }, [])
          .map((f) => f.id)
          .filter((id) => id.endsWith("2024"));
      expect(ids(null).length).toBeGreaterThan(1);
      expect(ids(2024)).toEqual(ids(null));
    },
  );
});

describe("Vorauszahlungen je Rechtsform", () => {
  /** Titel und Datum der Hinweise, Fenster 1.3.2026 bis 1.3.2027 */
  const hinweise = (rechtsform: Parameters<typeof kontext>[0], company: Partial<Kontext["company"]> = {}) => {
    const c = kontext(rechtsform);
    return vorauszahlungFristen({ ...c, company: { ...c.company, ...company } });
  };
  const steuern = (fristen: { titel: string }[]) => [...new Set(fristen.map((f) => f.titel.split("-")[0]))];

  it("GbR: keine zur Einkommensteuer, auch mit persönlichen Angaben; Gewerbesteuer als Gewerbebetrieb (§ 5 Abs. 1 Satz 3 GewStG)", () => {
    expect(hinweise("gbr", { einkunftsart: "selbstaendig" })).toEqual([]);
    expect(steuern(hinweise("gbr", { einkunftsart: "gewerbe" }))).toEqual(["Gewerbesteuer"]);
  });

  it("Einzelunternehmen: die Termine im Fenster", () => {
    expect(hinweise("einzelunternehmen").map((f) => f.datum)).toEqual(["2026-03-10", "2026-06-10", "2026-09-10", "2026-12-10"]);
  });
  it("e.K. hat dieselben Einkommensteuer-Vorauszahlungstermine", () => {
    expect(hinweise("ek")).toEqual(hinweise("einzelunternehmen"));
  });

  it("gewerbliches Einzelunternehmen: dazu Gewerbesteuer, auch ohne persönliche Angaben (#4380)", () => {
    expect(steuern(hinweise("einzelunternehmen", { einkunftsart: "selbstaendig" }))).toEqual(["Einkommensteuer"]);
    expect(steuern(hinweise("einzelunternehmen", { einkunftsart: "gewerbe" }))).toEqual(["Einkommensteuer", "Gewerbesteuer"]);
    // 15.8.2026 ist ein Samstag, 15.11.2026 ein Sonntag (§ 108 Abs. 3 AO)
    expect(hinweise("einzelunternehmen", { einkunftsart: "gewerbe", taxpayer: {} }).map((f) => [f.id, f.datum, f.titel, f.status])).toEqual([
      ["gewstvz-2026-q2", "2026-05-15", "Gewerbesteuer-Vorauszahlung 2/2026", "hinweis"],
      ["gewstvz-2026-q3", "2026-08-17", "Gewerbesteuer-Vorauszahlung 3/2026", "hinweis"],
      ["gewstvz-2026-q4", "2026-11-16", "Gewerbesteuer-Vorauszahlung 4/2026", "hinweis"],
      ["gewstvz-2027-q1", "2027-02-15", "Gewerbesteuer-Vorauszahlung 1/2027", "hinweis"],
    ]);
  });

  it.each(["gmbh", "ug"] as const)("%s: Körperschaft- und Gewerbesteuer, keine Einkommensteuer (#4380)", (rechtsform) => {
    const fristen = hinweise(rechtsform);
    expect(steuern(fristen)).toEqual(["Körperschaftsteuer", "Gewerbesteuer"]);
    expect(fristen.filter((f) => f.id.startsWith("kstvz-")).map((f) => f.datum)).toEqual(["2026-03-10", "2026-06-10", "2026-09-10", "2026-12-10"]);
  });

  it("Wirtschaftsjahr ab Juli: dieselben Tage, gezählt für das Jahr, in dem es endet", () => {
    const titel = hinweise("gmbh", { wirtschaftsjahrBeginn: 7 }).map((f) => `${f.datum} ${f.titel}`);
    expect(titel).toContain("2026-06-10 Körperschaftsteuer-Vorauszahlung 4/2026");
    expect(titel).toContain("2026-09-10 Körperschaftsteuer-Vorauszahlung 1/2027");
    expect(titel).toContain("2026-08-17 Gewerbesteuer-Vorauszahlung 1/2027");
    expect(titel).toContain("2027-02-15 Gewerbesteuer-Vorauszahlung 3/2027");
  });

  it("jede Steuer lässt sich für sich abstellen (#4380)", () => {
    expect(steuern(hinweise("gmbh", { taxpayer: { keineVorauszahlungen: true } }))).toEqual(["Gewerbesteuer"]);
    expect(steuern(hinweise("gmbh", { taxpayer: { keineGewerbesteuerVorauszahlungen: true } }))).toEqual(["Körperschaftsteuer"]);
    const gewerbe = (taxpayer: Kontext["company"]["taxpayer"]) =>
      steuern(hinweise("ek", { einkunftsart: "gewerbe", taxpayer: { ...PERSON, ...taxpayer } as never }));
    expect(gewerbe({ keineVorauszahlungen: true })).toEqual(["Gewerbesteuer"]);
    expect(gewerbe({ keineGewerbesteuerVorauszahlungen: true })).toEqual(["Einkommensteuer"]);
  });

  it("Gewerbesteuer: der Link führt zum Haken statt zum Finanzamt", () => {
    const links = Object.fromEntries(hinweise("gmbh").map((f) => [f.titel.split("-")[0], f.link]));
    expect(links).toEqual({ Körperschaftsteuer: "/finanzamt", Gewerbesteuer: "/einstellungen?bereich=persoenlich" });
  });
});

describe("Hinterlegung des Jahresabschlusses (#4378)", () => {
  const firma = (company: Partial<Kontext["company"]>, start = "2024-10"): Kontext => {
    const c = kontext("gmbh");
    return { ...c, start, company: { ...c.company, ...company } };
  };
  const termine = (c: Kontext, vermerkt: number[] = []) => hinterlegungFristen(c, vermerkt).map((f) => [f.id, f.datum, f.status]);

  it.each(["einzelunternehmen", "ek", "gbr"] as const)("%s: keine", (rechtsform) => {
    expect(hinterlegungFristen(kontext(rechtsform), [])).toEqual([]);
  });

  it.each(["gmbh", "ug"] as const)("%s: ein Jahr nach dem Stichtag (§ 325 Abs. 1a HGB), auch am Sonntag, erledigt mit dem Vermerk", (rechtsform) => {
    // 31.12.2028 ist ein Sonntag; die Frist ist keine der Abgabenordnung und bleibt stehen
    const c = { ...firma({ rechtsform }, "2025-03"), today: "2028-01-02" };
    expect(termine(c, [2025])).toEqual([
      ["hinterlegung-2025", "2026-12-31", "erledigt"],
      ["hinterlegung-2026", "2027-12-31", "offen"],
      ["hinterlegung-2027", "2028-12-31", "offen"],
      ["hinterlegung-2028", "2029-12-31", "offen"],
    ]);
  });

  it("Wirtschaftsjahr ab Oktober: ein Jahr nach dem 30. September", () => {
    const c = { ...firma({ wirtschaftsjahrBeginn: 10 }, "2025-10"), today: "2026-10-01" };
    expect(termine(c)).toEqual([["hinterlegung-2026", "2027-09-30", "offen"]]);
  });

  it("nach einem Umzug: gegründet 2020, Buchungen ab 2023 übernommen, erste Jahreserklärung aus Haben 2025: frühere Jahre fehlen", () => {
    const c = { ...firma({ foundedOn: "2020-05-01", ersteJahreserklaerung: 2025 }, "2023-01"), today: "2026-12-21" };
    expect(termine(c)).toEqual([
      ["hinterlegung-2025", "2026-12-31", "offen"],
      ["hinterlegung-2026", "2027-12-31", "offen"],
    ]);
  });

  it("nach einem Umzug mit erster Jahreserklärung aus Haben 2026: Der Abschluss 2025 fehlt, auch wenn es die Firma schon gab", () => {
    const c = { ...firma({ foundedOn: "2020-05-01", ersteJahreserklaerung: 2026 }, "2023-01"), today: "2027-03-01" };
    expect(termine(c)).toEqual([
      ["hinterlegung-2026", "2027-12-31", "offen"],
      ["hinterlegung-2027", "2028-12-31", "offen"],
    ]);
  });

  it("beginnt mit dem Jahr, in dem das erste Wirtschaftsjahr endet, oder mit der ersten Jahreserklärung aus Haben", () => {
    const erste = (company: Partial<Kontext["company"]>, start = "2025-10") =>
      hinterlegungFristen({ ...firma(company, start), today: "2027-03-01" }, [])[0]?.id;
    expect(erste({})).toBe("hinterlegung-2025");
    expect(erste({ wirtschaftsjahrBeginn: 10 })).toBe("hinterlegung-2026");
    expect(erste({ ersteJahreserklaerung: 2026 })).toBe("hinterlegung-2026");
    expect(erste({ wirtschaftsjahrBeginn: 10, ersteJahreserklaerung: 2025, foundedOn: "2025-10-01" })).toBe("hinterlegung-2026");
  });

  it.each([
    ["Buchungen seit 2022", {}],
    ["erste Jahreserklärung aus Haben 2023", { ersteJahreserklaerung: 2023, foundedOn: "2020-05-01" }],
  ])("%s: frühestens der Abschluss 2025, ältere stehen nicht als überfällig da", (_, company) => {
    const c = { ...firma(company, "2022-01"), today: "2026-12-29" };
    expect(termine(c)).toEqual([
      ["hinterlegung-2025", "2026-12-31", "offen"],
      ["hinterlegung-2026", "2027-12-31", "offen"],
    ]);
  });

  it("frühestens der Abschluss 2025 heißt bei abweichendem Wirtschaftsjahr: das 2025 endende", () => {
    const c = { ...firma({ wirtschaftsjahrBeginn: 10 }, "2022-01"), today: "2026-03-01" };
    expect(termine(c)[0]).toEqual(["hinterlegung-2025", "2026-09-30", "offen"]);
  });

  it("nur im Fenster der Liste", () => {
    expect(termine({ ...firma({}), relevant: (datum) => datum <= "2026-12-31" })).toEqual([["hinterlegung-2025", "2026-12-31", "offen"]]);
  });
});
