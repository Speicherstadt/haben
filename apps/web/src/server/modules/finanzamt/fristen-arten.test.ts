import { describe, expect, it, vi } from "vitest";

// Die beiden Arten brauchen nichts aus den Modulen mit Datenbank, die fristen-arten.ts für die anderen Arten lädt
vi.mock("../stammdaten/index.ts", () => ({}));
vi.mock("../ausschuettung/index.ts", () => ({}));
vi.mock("../lohn/index.ts", () => ({}));
vi.mock("../umsatzsteuer/index.ts", () => ({}));
vi.mock("../sv-meldungen/index.ts", () => ({}));

import { erklaerungFristen, vorauszahlungFristen, type Kontext } from "./fristen-arten.ts";

/*
 * Erklärungen und Vorauszahlungen je Rechtsform, ohne Datenbank: Die GbR gibt eine Anlage EÜR ab, aber keine
 * Einkommensteuererklärung und zahlt keine Einkommensteuer-Vorauszahlungen; ihr Gewinn wird gesondert und einheitlich
 * festgestellt (§ 180 Abs. 1 Satz 1 Nr. 2 Buchst. a AO). Persönliche Angaben einer Ansprechperson ändern daran nichts.
 */

const PERSON = { a: { vorname: "Max", name: "Muster" } };

function kontext(rechtsform: "einzelunternehmen" | "ek" | "gbr" | "gmbh"): Kontext {
  return {
    today: "2026-03-01",
    bis: "2027-03-01",
    start: "2025-01",
    bundesland: "BY",
    company: { rechtsform, taxpayer: PERSON } as unknown as Kontext["company"],
    relevant: () => true,
    kleinunternehmerAm: () => false,
  };
}

const arten = (fristen: { id: string }[]) => [...new Set(fristen.map((f) => f.id.replace(/-\d{4}$/, "")))];

describe("Fristen der Erklärungen je Rechtsform", () => {
  it("GbR: Umsatzsteuer und Anlage EÜR, keine Einkommensteuer", () => {
    expect(arten(erklaerungFristen(kontext("gbr"), []))).toEqual(["ust", "euer"]);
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
});

describe("Einkommensteuer-Vorauszahlungen je Rechtsform", () => {
  it("GbR: keine, auch mit persönlichen Angaben", () => {
    expect(vorauszahlungFristen(kontext("gbr"))).toEqual([]);
  });

  it("Einzelunternehmen: die Termine im Fenster", () => {
    expect(vorauszahlungFristen(kontext("einzelunternehmen")).map((f) => f.datum)).toEqual(["2026-03-10", "2026-06-10", "2026-09-10", "2026-12-10"]);
  });
  it("e.K. hat dieselben Einkommensteuer-Vorauszahlungstermine", () => {
    expect(vorauszahlungFristen(kontext("ek"))).toEqual(vorauszahlungFristen(kontext("einzelunternehmen")));
  });
});
