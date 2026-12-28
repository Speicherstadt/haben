import { describe, expect, it } from "vitest";
import { darlehenAbgleich, darlehenAbgleichText, darlehenBestandAm, darlehenTiefstand } from "./darlehen-bestand.ts";
import { DARLEHEN_KONTEN, darlehenTeilFehler } from "./darlehen.ts";

describe("Bestand eines Darlehens zu einem Datum (#325)", () => {
  const uebernommen = { betrag: 20_000_00, stichtag: "2026-01-31" };
  const raten = [
    { datum: "2026-02-15", betrag: -800_00 },
    { datum: "2026-03-15", betrag: -800_00 },
    // Sondertilgung
    { datum: "2026-06-30", betrag: -5_000_00 },
  ];

  it("zählt Bewegungen bis einschließlich des Tages; am Stichtag gilt die Restschuld nach Tagesabschluss", () => {
    expect(darlehenBestandAm(uebernommen, raten, "2026-01-31")).toBe(20_000_00);
    expect(darlehenBestandAm(uebernommen, raten, "2026-02-14")).toBe(20_000_00);
    expect(darlehenBestandAm(uebernommen, raten, "2026-02-15")).toBe(19_200_00);
    expect(darlehenBestandAm(uebernommen, raten, "2026-12-31")).toBe(13_400_00);
  });

  it("ist vor der Übernahme unbekannt, bei einem neuen Darlehen vor der Auszahlung null", () => {
    expect(darlehenBestandAm(uebernommen, raten, "2026-01-30")).toBeNull();
    const neu = { betrag: 0, stichtag: null };
    expect(darlehenBestandAm(neu, [{ datum: "2026-04-01", betrag: 10_000_00 }], "2026-03-31")).toBe(0);
  });

  it("eine Aufhebung wirkt ab ihrem Tag, davor bleibt der Bestand", () => {
    const aufgehoben = [...raten, { datum: "2026-07-10", betrag: 5_000_00 }];
    expect(darlehenBestandAm(uebernommen, aufgehoben, "2026-06-30")).toBe(13_400_00);
    expect(darlehenBestandAm(uebernommen, aufgehoben, "2026-07-10")).toBe(18_400_00);
  });

  it("Tiefstand ab einem Tag: Eine spätere Auszahlung deckt keine frühere Tilgung", () => {
    const neu = { betrag: 0, stichtag: null };
    const spaeter = [
      { datum: "2026-04-01", betrag: 1_000_00 },
      { datum: "2026-05-01", betrag: -900_00 },
      { datum: "2026-08-01", betrag: 5_000_00 },
    ];
    expect(darlehenTiefstand(neu, spaeter, "2026-04-01")).toEqual({ bestand: 100_00, tag: "2026-05-01" });
    expect(darlehenTiefstand(neu, spaeter, "2026-03-01")).toEqual({ bestand: 0, tag: "2026-03-01" });
    // Am letzten Tag ist der Tiefstand der heutige Bestand
    expect(darlehenTiefstand(neu, spaeter, "2026-08-01")).toEqual({ bestand: 5_100_00, tag: null });
    expect(darlehenTiefstand(uebernommen, raten, "2026-02-15")).toEqual({ bestand: 13_400_00, tag: null });
  });

  it("Zahlungen desselben Tages zählen zusammen, gleich in welcher Reihenfolge", () => {
    const tag = [
      { datum: "2026-04-01", betrag: -200_00 },
      { datum: "2026-04-01", betrag: 1_000_00 },
    ];
    expect(darlehenTiefstand({ betrag: 0, stichtag: null }, tag, "2026-04-01")).toEqual({ bestand: 800_00, tag: null });
  });

  it("die Meldung nennt den Tag, wenn nicht der heutige Bestand die Grenze ist", () => {
    expect(darlehenTeilFehler("tilgung", -500_00, 100_00)).toMatch(/höher als der Bestand des Darlehens \(100,00\s€\)\.$/);
    expect(darlehenTeilFehler("tilgung", -500_00, 100_00, "2026-05-01")).toMatch(/höher als der Bestand des Darlehens am 01\.05\.2026 \(100,00\s€\)/);
    expect(darlehenTeilFehler("tilgung", -100_00, 100_00, "2026-05-01")).toBeNull();
  });
});

describe.each(["SKR03", "SKR04"] as const)("Abgleich der Darlehen mit dem Journal, %s (#325)", (kr) => {
  const k = DARLEHEN_KONTEN[kr];

  it("stimmt, wenn die Konten einer Gruppe zusammen den Bestand ergeben, auch nach einer Umgliederung", () => {
    const darlehen = [
      { geber: "bank" as const, bestand: 10_000_00 },
      { geber: "bank" as const, bestand: 1_200_00 },
    ];
    // 9.600 € kurzfristig auf das Konto „bis 1 Jahr“ umgegliedert
    const salden = [
      { account: k.bank.bis5, saldo: -1_600_00 },
      { account: k.bank.bis1, saldo: -9_600_00 },
      { account: k.sonstige.ohne, saldo: -7_00 },
    ];
    // Die sonstigen Darlehen haben kein Darlehen in Haben: kein Vergleich
    expect(darlehenAbgleich(kr, darlehen, salden)).toEqual([]);
  });

  it("nennt fehlende Eröffnungswerte je Gruppe mit den Konten", () => {
    const [bank, ...weitere] = darlehenAbgleich(kr, [{ geber: "bank", bestand: 19_200_00 }], [{ account: k.bank.ohne, saldo: 800_00 }]);
    expect(weitere).toEqual([]);
    expect(bank).toEqual({ geber: "bank", konten: Object.values(k.bank), darlehen: 19_200_00, journal: -800_00 });
    const text = darlehenAbgleichText(bank!, "2026-12-31");
    expect(text).toMatch(/19\.200,00\s€/);
    expect(text).toMatch(/im Journal .*-800,00\s€/);
    expect(text).toContain("31.12.2026");
    expect(text).toContain(`${k.bank.ohne}, ${k.bank.bis1}, ${k.bank.bis5} und ${k.bank.ueber5} zusammen`);
  });

  it("vergleicht nicht, solange der Bestand eines Darlehens unbekannt ist", () => {
    const darlehen = [
      { geber: "bank" as const, bestand: null },
      { geber: "sonstige" as const, bestand: 500_00 },
    ];
    // Auf dem Konto der Bank steht eine Schuld: Ohne bekannten Bestand wäre sie sonst als Abweichung gemeldet
    const salden = [{ account: k.bank.bis5, saldo: -8_000_00 }];
    expect(darlehenAbgleich(kr, darlehen, salden).map((a) => a.geber)).toEqual(["sonstige"]);
  });
});
