import { describe, expect, it } from "vitest";
import { buildEuerXml, type AveuerAnlage } from "./euer-erklaerung.ts";
import { buildUstErklaerungXml } from "./ust-erklaerung.ts";
import { estGewinnNutzdaten } from "./est-gewinn.ts";
import { elsterFelder, meinElsterWerte, NUR_AUSLESEN } from "./felder.ts";
import { ustvaNutzdaten } from "./xml.ts";

const base = {
  year: 2025,
  steuernummer13: "2893081508152",
  bundesland: "BW",
  absender: { name: "Tris Software", strasse: "Hauptstr. 1", plz: "70173", ort: "Stuttgart" },
  herstellerId: "74931",
  produktVersion: "0.1.0",
  test: true,
};

describe("elsterFelder", () => {
  it("liest die Felder der Umsatzsteuererklärung mit Abschnitt, ohne Transferkopf", () => {
    const xml = buildUstErklaerungXml({
      ...base,
      versteuerung: "ist",
      figures: { base19: 10_000_049, tax19: 1_900_009, base7: 50_000, tax7: 3_500, vorsteuer: 120_000, vorauszahlungen: 1_700_000 },
    });
    const felder = elsterFelder(xml);
    const feld = (kennung: string) => felder.find((f) => f.kennung === kennung);
    expect(feld("E3003303")).toMatchObject({ wert: "100000", zeile: null });
    expect(feld("E3003303")!.pfad).toContain("Umsaetze");
    expect(feld("E3003304")?.wert).toBe("19000,09");
    expect(feld("E3002203")?.wert).toBe("2");
    expect(felder.every((f) => /^E\d{7}$/.test(f.kennung))).toBe(true);
    expect(felder.map((f) => f.kennung)).not.toContain("HerstellerID");
  });

  it("nummeriert Mehrfachzeilen wie die Anlagegüter einer Gruppe, einfache Felder bleiben ohne Zeile", () => {
    const anlagen: AveuerAnlage[] = [
      {
        gruppe: "andere",
        bezeichnung: "MacBook Pro",
        anschaffung: "2025-02-01",
        anschaffungskosten: 233_333,
        buchwertBeginn: 233_333,
        afa: 233_333,
        abgang: 0,
        buchwertEnde: 0,
      },
      {
        gruppe: "andere",
        bezeichnung: "Monitor & Dock",
        anschaffung: "2025-03-01",
        anschaffungskosten: 90_000,
        buchwertBeginn: 90_000,
        afa: 90_000,
        abgang: 0,
        buchwertEnde: 0,
      },
    ];
    const xml = buildEuerXml({
      ...base,
      allgemein: { artDesBetriebs: "Softwareentwicklung", einkunftsart: "selbstaendig" },
      figures: { steuerpflichtig: 8_000_000, vereinnahmteUst: 1_520_000, edv: 60_000 },
      anlagen,
    });
    const felder = elsterFelder(xml);
    expect(felder.find((f) => f.kennung === "E6000401")).toMatchObject({ wert: "80000,00", zeile: null });
    const namen = felder.filter((f) => f.wert === "MacBook Pro" || f.wert === "Monitor & Dock");
    expect(namen.map((f) => [f.wert, f.zeile])).toEqual([
      ["MacBook Pro", 1],
      ["Monitor & Dock", 2],
    ]);
    expect(namen[0]!.kennung).toBe(namen[1]!.kennung);
  });

  it("liest auch Nutzdaten ohne Umschlag und dekodiert Zeichenreferenzen", () => {
    const xml = `<?xml version="1.0"?><Anmeldungssteuern><X><E1234567>A &amp; B &#8222;C&#8220;</E1234567><Leer/></X></Anmeldungssteuern>`;
    expect(elsterFelder(xml)).toEqual([{ kennung: "E1234567", wert: "A & B „C“", pfad: ["Anmeldungssteuern", "X"], zeile: null, person: null }]);
  });
});

describe("Personen und Voranmeldung", () => {
  const estXml = () => estGewinnNutzdaten(2025, { einkunftsart: "selbstaendig", taetigkeit: "IT-Beratung", betrag: 8_543_250 });

  it("ordnet die Anlage S der Person A zu und zählt sie nicht als Mehrfachzeile", () => {
    const felder = elsterFelder(estXml());
    expect(felder).toEqual([
      { kennung: "E0803101", wert: "IT-Beratung", pfad: ["E10", "S", "Gewinn", "Freiber_T"], zeile: null, person: "A" },
      { kennung: "E0803202", wert: "85433", pfad: ["E10", "S", "Gewinn", "Freiber_T"], zeile: null, person: "A" },
    ]);
  });

  it("Gewerbe: Anlage G mit Tätigkeit und Gewinn, ein Verlust negativ", () => {
    const felder = elsterFelder(estGewinnNutzdaten(2025, { einkunftsart: "gewerbe", taetigkeit: " ", betrag: -100_050 }));
    expect(felder.map(({ kennung, wert, person }) => [kennung, wert, person])).toEqual([
      ["E0800301", "Gewerbebetrieb", "A"],
      ["E0800302", "-1001", "A"],
    ]);
  });

  it("Werte der Einkommensteuer tragen den Namen der Person", () => {
    const werte = meinElsterWerte("est", 2025, estXml(), new Date("2026-03-01T00:00:00Z"), { personen: { A: "Max Muster", B: null } });
    expect(werte).toMatchObject({ formular: "est", jahr: 2025, zeitraum: null, personen: { A: "Max Muster", B: null } });
  });

  it("Voranmeldung: Kennzahlen mit Komma, ohne Kz 09, Zeitraum als eigenes Feld", () => {
    const xml = ustvaNutzdaten({
      period: { year: 2026, month: 10 },
      steuernummer13: "9198011310010",
      figures: { kz81: 290_040, kz86: 0, kz66: 17_355, kz83: 37_745 },
      datenlieferant: { name: "Testfirma", strasse: "Hauptstr. 1", plz: "10115", ort: "Berlin" },
      herstellerId: NUR_AUSLESEN,
    }).join("\n");
    const werte = meinElsterWerte("ustvaeru", 2026, xml, new Date("2026-11-02T10:00:00Z"), { zeitraum: "10" });
    expect(werte).toMatchObject({ formular: "ustvaeru", jahr: 2026, zeitraum: "10", personen: null });
    expect(werte.felder.map((f) => [f.kennung, f.wert])).toEqual([
      ["Zeitraum", "10"],
      ["Kz66", "173,55"],
      ["Kz81", "2900"],
      ["Kz83", "377,45"],
    ]);
  });
});

describe("Sonder-AfA in EÜR und AVEÜR", () => {
  it.each([2023, 2024, 2025, 2026])("meldet die Einzelbeträge und Summen getrennt (%i)", (year) => {
    const anlagen: AveuerAnlage[] = (["kfz", "buero", "andere"] as const).map((gruppe, index) => ({
      gruppe,
      bezeichnung: gruppe,
      anschaffung: `${year}-01-01`,
      anschaffungskosten: 100_000,
      buchwertBeginn: 100_000,
      afa: 10_000,
      sonderAfa: (index + 1) * 5_000,
      abgang: 0,
      buchwertEnde: 90_000 - (index + 1) * 5_000,
    }));
    const xml = buildEuerXml({
      ...base,
      year,
      allgemein: { artDesBetriebs: "Softwareentwicklung", einkunftsart: "selbstaendig" },
      figures: { afaBeweglich: 30_000, sonderAfa: 30_000 },
      anlagen,
    });
    expect(xml).toMatch(/<E6002101>300,00<\/E6002101>\s*<E6002201>300,00<\/E6002201>/);
    expect(xml).toMatch(/<E6007371>300,00<\/E6007371>\s*<E6007372>300,00<\/E6007372>/);
    for (const [id, value] of [
      ["7318", "50,00"],
      ["7319", "50,00"],
      ["7338", "100,00"],
      ["7339", "100,00"],
      ["7358", "150,00"],
      ["7359", "150,00"],
    ]) {
      expect(xml).toContain(`<E600${id}>${value}</E600${id}>`);
    }
  });
});

it("ordnet IAB-Betraege der Gewinnkorrektur und Herabsetzung der AfA zu", () => {
  const xml = buildEuerXml({
    ...base,
    allgemein: { artDesBetriebs: "IT", einkunftsart: "gewerbe" },
    figures: {
      kleinunternehmer: 10_000_000,
      iabAbzug: 2_000_000,
      iabHinzurechnungVorjahr: 1_500_000,
      iabHinzurechnungVorZweiJahren: 20_000,
      iabHinzurechnungVorDreiJahren: 30_000,
      iabHerabsetzung: 500_000,
    },
    anlagen: [],
  });
  const felder = Object.fromEntries(elsterFelder(xml).map((feld) => [feld.kennung, feld.wert]));
  expect(felder).toMatchObject({
    E6003102: "5000,00",
    E6004804: "20000,00",
    E6007502: "15000,00",
    E6007402: "200,00",
    E6007302: "300,00",
    E6005301: "5000,00",
    E6006801: "90500,00",
    E6007202: "90500,00",
  });
});
