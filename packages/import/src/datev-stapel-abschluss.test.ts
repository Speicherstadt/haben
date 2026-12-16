import { abschluss } from "@haben/core";
import { describe, expect, it } from "vitest";
import { datevSalden, datevSteuerHinweise } from "./index.ts";

/*
 * Ein Jahr aus dem Stapel einer Kanzlei, nachgestellt mit erfundenen Konten und Beträgen (#2594, #2595): Sachkonten ohne
 * führende Null, Eröffnung über 9000, 9008 und 9009, Personenkonten mit Gegensaldo, Automatikkonten, § 13b, BU 9 auf der
 * Rechnungsabgrenzung, BU 40 und die Umbuchungen der Steuerkonten im Abschluss. Bilanz und GuV von Hand gerechnet.
 */

const K = {
  SKR03: {
    bank: "1200",
    pkw: "320",
    kapital: "800",
    rueckstellung: "977",
    gewinnvortrag: "860",
    rap: "980",
    erloes: "8400",
    sachbezug: "8611",
    fremdleistung: "3106",
    leistungAusland: "3125",
    buero: "4930",
    gehalt: "4120",
    afa: "4832",
    vorsteuer: "1576",
    vorsteuerRc: "1577",
    ust: "1776",
    ustRc: "1787",
    vorauszahlung: "1780",
    ustLaufend: "1789",
  },
  SKR04: {
    bank: "1800",
    pkw: "520",
    kapital: "2900",
    rueckstellung: "3095",
    gewinnvortrag: "2970",
    rap: "1900",
    erloes: "4400",
    sachbezug: "4947",
    fremdleistung: "5906",
    leistungAusland: "5925",
    buero: "6815",
    gehalt: "6020",
    afa: "6222",
    vorsteuer: "1406",
    vorsteuerRc: "1407",
    ust: "3806",
    ustRc: "3837",
    vorauszahlung: "3820",
    ustLaufend: "3840",
  },
} as const;

type Zeile = [number, "S" | "H", string, string, string?];

function stapel(k: (typeof K)[keyof typeof K]): Zeile[] {
  return [
    // Eröffnung: Sachkonten über 9000, Debitoren über 9008, Kreditoren über 9009; zusammen null, einzeln nicht
    [2_500_000, "S", k.bank, "9000"],
    [1_200_000, "S", k.pkw, "9000"],
    [2_500_000, "S", "9000", k.kapital],
    [120_000, "S", "9000", k.rueckstellung],
    [1_199_000, "S", "9000", k.gewinnvortrag],
    [238_000, "S", "10001", "9008"],
    [119_000, "S", "9009", "70001"],
    // Offene Posten aus dem Vorjahr bezahlt
    [238_000, "S", k.bank, "10001"],
    [119_000, "S", "70001", k.bank],
    // Ausgangsrechnungen mit Automatik 19 %, eine bezahlt, eine offen; ein Kunde zahlt voraus
    [5_950_000, "S", "10002", k.erloes],
    [5_950_000, "S", k.bank, "10002"],
    [1_190_000, "S", "10003", k.erloes],
    [50_000, "S", k.bank, "10004"],
    // Fremdleistung 19 % (Automatik) und Leistung nach § 13b, beide bezahlt
    [2_380_000, "H", "70002", k.fremdleistung],
    [2_380_000, "S", "70002", k.bank],
    [1_000_000, "H", "70003", k.leistungAusland],
    [1_000_000, "S", "70003", k.bank],
    // Lieferant bekommt zu viel überwiesen
    [30_000, "S", "70005", k.bank],
    // Bürobedarf mit BU 9, Abgrenzung mit BU 9 gegen einen Kreditor (offen), Fremdleistung mit BU 40 ohne Steuer
    [119_000, "S", k.buero, k.bank, "9"],
    [59_500, "H", "70004", k.rap, "9"],
    [11_900, "S", k.fremdleistung, k.bank, "40"],
    // Gehalt und Sachbezug mit Automatik 19 %
    [400_000, "S", k.gehalt, k.bank],
    [23_800, "S", k.gehalt, k.sachbezug],
    [300_000, "S", k.afa, k.pkw],
    // Vorauszahlung und die Umbuchungen der Kanzlei auf „Umsatzsteuer laufendes Jahr“
    [500_000, "S", k.vorauszahlung, k.bank],
    [408_500, "S", k.ustLaufend, k.vorsteuer],
    [190_000, "S", k.ustLaufend, k.vorsteuerRc],
    [1_143_800, "S", k.ust, k.ustLaufend],
    [190_000, "S", k.ustRc, k.ustLaufend],
    [500_000, "S", k.ustLaufend, k.vorauszahlung],
  ];
}

describe.each(["SKR03", "SKR04"] as const)("Abschluss aus einem nachgestellten Kanzleistapel (%s)", (kontenrahmen) => {
  const bookings = stapel(K[kontenrahmen]).map(([amount, side, account, contraAccount, buKey = ""]) => ({ amount, side, account, contraAccount, buKey }));

  it("ergibt Bilanz und GuV wie von Hand gerechnet", () => {
    const report = abschluss(kontenrahmen, datevSalden(bookings, kontenrahmen));
    // Erlöse 50.000 + 10.000; sonstige Erträge Sachbezug 200
    expect(report.guv.umsatzerloese).toBe(6_000_000);
    expect(report.guv.sonstigeErtraege).toBe(20_000);
    // Fremdleistung 20.000 netto + 119 mit BU 40, § 13b 10.000 netto
    expect(report.guv.materialaufwand).toBe(2_011_900 + 1_000_000);
    // Gehalt 4.000 + Sachbezug 238 brutto
    expect(report.guv.personalaufwand).toBe(423_800);
    expect(report.guv.abschreibungen).toBe(300_000);
    expect(report.guv.sonstigeAufwendungen).toBe(100_000);
    expect(report.jahresergebnis).toBe(6_020_000 - 3_835_700);
    expect(report.bilanz).toEqual({
      // Pkw 12.000 − 3.000
      "aktiva.A": 900_000,
      // Forderung 11.900, Überzahlung an den Lieferanten 300, Bank 41.781
      "aktiva.B": 1_190_000 + 30_000 + 4_178_100,
      // Abgrenzung 500 netto
      "aktiva.C": 50_000,
      "aktiva.D": 0,
      "aktiva.E": 0,
      // Kapital 25.000, Gewinnvortrag 11.990, Jahresüberschuss 21.843
      "passiva.A": 2_500_000 + 1_199_000 + 2_184_300,
      "passiva.B": 120_000,
      // Kreditor 595, Vorauszahlung des Kunden 500, Umsatzsteuer 2.353 (13.338 − 5.985 − 5.000)
      "passiva.C": 59_500 + 50_000 + 235_300,
      "passiva.D": 0,
      "passiva.E": 0,
    });
    expect(report.aktiva).toBe(6_348_100);
    expect(report.passiva).toBe(report.aktiva);
    expect(report.nichtZugeordnet).toEqual([]);
    // 9000, 9008 und 9009 gleichen sich zusammen aus
    expect(report.offeneVortraege.reduce((s, k) => s + k.saldo, 0)).toBe(0);
    expect(datevSteuerHinweise(bookings, kontenrahmen)).toEqual([]);
  });
});
