import { describe, expect, it } from "vitest";
import { kennzahlenAusJournal } from "./journal-kennzahlen.ts";
import { ACCOUNTS, type Kontenrahmen } from "./posting.ts";
import { anteil13b, steuer13bUmbuchung } from "./steuer13b-anteile.ts";

/*
 * Anteil und Umbuchung der geparkten Steuer nach § 13b (#2181): Eine Zahlung vor der Ausführung bringt ihren Anteil in den
 * Monat der Zahlung (§ 13b Abs. 4 Satz 2 UStG), der Rest kommt mit Ablauf des Monats der Leistung. Kumuliert gerundet,
 * damit alle Anteile zusammen genau die gebuchte Steuer ergeben.
 */

const gesamt = { base: 100_000, tax: 19_000, abziehbar: 19_000 };

describe("Anteil der Steuer nach § 13b an einem erledigten Betrag (#2181)", () => {
  it("halb bezahlt: die Hälfte von Bemessungsgrundlage, Steuer und abziehbarem Teil", () => {
    expect(anteil13b(gesamt, 100_000, 50_000)).toEqual({ base: 50_000, tax: 9_500, abziehbar: 9_500 });
  });

  it("ganz bezahlt: genau der gebuchte Betrag", () => {
    expect(anteil13b({ base: 99_999, tax: 19_000, abziehbar: 13_300 }, 99_999, 99_999)).toEqual({ base: 99_999, tax: 19_000, abziehbar: 13_300 });
  });

  it("drei Drittel: kumuliert gerundet, zusammen die ganze Steuer", () => {
    const klein = { base: 1_000, tax: 190, abziehbar: 190 };
    const stand = [333, 667, 1_000].map((erledigt) => anteil13b(klein, 1_000, erledigt));
    expect(stand.map((s) => s.tax)).toEqual([63, 127, 190]);
    expect(stand.map((s) => s.base)).toEqual([333, 667, 1_000]);
  });

  it("über den Betrag hinaus oder darunter: begrenzt auf den Beleg bzw. null", () => {
    expect(anteil13b(gesamt, 100_000, 120_000)).toEqual(gesamt);
    expect(anteil13b(gesamt, 100_000, -5_000)).toEqual({ base: 0, tax: 0, abziehbar: 0 });
    expect(anteil13b(gesamt, 0, 0)).toEqual({ base: 0, tax: 0, abziehbar: 0 });
  });
});

describe.each(["SKR03", "SKR04"] as Kontenrahmen[])("Umbuchung der Steuer nach § 13b (%s, #2181)", (kr) => {
  const a = ACCOUNTS[kr];

  it("Soll „in Folgeperiode fällig“ an Haben Umsatzsteuer § 13b mit Bemessungsgrundlage, Soll Vorsteuer § 13b an Zwischenkonto", () => {
    expect(steuer13bUmbuchung(gesamt, kr)).toEqual([
      { account: a.ustRcNochNichtEntstanden, debit: 19_000, credit: 0, taxCode: "RC13bEU" },
      { account: a.ustRc, debit: 0, credit: 19_000, taxCode: "RC13bEU", basis: 100_000 },
      { account: a.vorsteuerRc, debit: 19_000, credit: 0, taxCode: "VSt13b" },
      { account: a.vorsteuerNochNichtAbziehbar, debit: 0, credit: 19_000, taxCode: "VSt13b" },
    ]);
  });

  it("zählt im Journal als Kz 46, 47 und 67", () => {
    expect(kennzahlenAusJournal(kr, "soll", [steuer13bUmbuchung(gesamt, kr)])).toMatchObject({ kz46: 100_000, kz47: 19_000, kz67: 19_000 });
    expect(kennzahlenAusJournal(kr, "ist", [steuer13bUmbuchung(gesamt, kr)])).toMatchObject({ kz46: 100_000, kz47: 19_000, kz67: 19_000 });
  });

  it("ohne Vorsteuerabzug nur die Umsatzsteuer; negativ dreht die Seiten und die Bemessungsgrundlage", () => {
    expect(steuer13bUmbuchung({ base: 100_000, tax: 19_000, abziehbar: 0 }, kr).map((l) => l.account)).toEqual([a.ustRcNochNichtEntstanden, a.ustRc]);
    const zurueck = steuer13bUmbuchung({ base: -50_000, tax: -9_500, abziehbar: -9_500 }, kr);
    expect(kennzahlenAusJournal(kr, "soll", [zurueck])).toMatchObject({ kz46: -50_000, kz47: -9_500, kz67: -9_500 });
    expect(steuer13bUmbuchung({ base: 0, tax: 0, abziehbar: 0 }, kr)).toEqual([]);
  });
});
