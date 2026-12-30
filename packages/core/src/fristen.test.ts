import { describe, expect, it } from "vitest";
import { abgabefrist, fristUeberfaellig, gewerbesteuertermine, tageBis, vorauszahlungNummer, vorauszahlungstermine } from "./fristen.ts";
import { naechsterWerktag } from "./holidays.ts";

describe("Fristen", () => {
  it("verschiebt auf den nächsten Werktag, Feiertage je Bundesland", () => {
    expect(naechsterWerktag("2026-10-03", "BW")).toBe("2026-10-05"); // Samstag, Tag der Deutschen Einheit
    expect(naechsterWerktag("2026-10-05", "BW")).toBe("2026-10-05");
    expect(naechsterWerktag("2025-10-31", "SN")).toBe("2025-11-03"); // Reformationstag in Sachsen, dann Wochenende
    expect(naechsterWerktag("2025-10-31", "BW")).toBe("2025-10-31");
  });

  it("kennt die Abgabefristen ohne Steuerberater, auch die verlängerten", () => {
    expect(abgabefrist(2025, "BW")).toBe("2026-07-31");
    expect(abgabefrist(2024, "BW")).toBe("2025-07-31");
    expect(abgabefrist(2023, "BW")).toBe("2024-09-02");
    expect(abgabefrist(2022, "BW")).toBe("2023-10-02");
    expect(abgabefrist(2026, "BW")).toBe("2027-08-02"); // 31.7.2027 ist ein Samstag
  });

  it("legt die Vorauszahlungen auf den 10. von März, Juni, September und Dezember", () => {
    expect(vorauszahlungstermine(2026, "BW")).toEqual(["2026-03-10", "2026-06-10", "2026-09-10", "2026-12-10"]);
    expect(vorauszahlungstermine(2027, "BW")).toEqual(["2027-03-10", "2027-06-10", "2027-09-10", "2027-12-10"]);
    expect(vorauszahlungstermine(2028, "BW")[2]).toBe("2028-09-11"); // 10.9.2028 ist ein Sonntag
  });

  it("Gewerbesteuer am 15. Februar, Mai, August und November, verschoben auf den nächsten Werktag", () => {
    // 15.05.2027 ist ein Samstag, der Montag danach Pfingstmontag; 15.08.2027 ein Sonntag
    expect(gewerbesteuertermine(2027, "BW")).toEqual(["2027-02-15", "2027-05-18", "2027-08-16", "2027-11-15"]);
    // Mariä Himmelfahrt ist nur im Saarland landesweit Feiertag
    expect(gewerbesteuertermine(2025, "SL")[2]).toBe("2025-08-18");
    expect(gewerbesteuertermine(2025, "BW")[2]).toBe("2025-08-15");
  });

  it("zählt die Vorauszahlungen im Wirtschaftsjahr, das im Jahr endet (§ 19 Abs. 1 Satz 2 GewStG, § 31 Abs. 2 KStG)", () => {
    const nummern = (termine: string[], beginnMonat: number) =>
      termine.map((t) => vorauszahlungNummer(t, beginnMonat)).map(({ nummer, jahr }) => `${nummer}/${jahr}`);
    const gewst = gewerbesteuertermine(2027, "BW");
    const kst = vorauszahlungstermine(2027, "BW");
    expect(nummern(gewst, 1)).toEqual(["1/2027", "2/2027", "3/2027", "4/2027"]);
    expect(nummern(kst, 1)).toEqual(["1/2027", "2/2027", "3/2027", "4/2027"]);
    // Wirtschaftsjahr ab Juli
    expect(nummern(gewst, 7)).toEqual(["3/2027", "4/2027", "1/2028", "2/2028"]);
    expect(nummern(kst, 7)).toEqual(["3/2027", "4/2027", "1/2028", "2/2028"]);
    // Ab März liegt der Februar noch im alten Wirtschaftsjahr, der März schon im neuen
    expect(nummern(gewst, 3)).toEqual(["4/2027", "1/2028", "2/2028", "3/2028"]);
    expect(nummern(kst, 3)).toEqual(["1/2028", "2/2028", "3/2028", "4/2028"]);
  });

  it("zählt Tage bis zur Frist", () => {
    expect(tageBis("2026-10-10", "2026-10-03")).toBe(7);
    expect(tageBis("2026-10-01", "2026-10-03")).toBe(-2);
  });
});

describe("fristUeberfaellig (#2103)", () => {
  it("offen ab dem Tag nach dem Datum, am Tag selbst noch rechtzeitig (§ 18 Abs. 1 Satz 1 UStG)", () => {
    expect(fristUeberfaellig({ status: "offen", datum: "2026-11-10" }, "2026-11-11")).toBe(true);
    expect(fristUeberfaellig({ status: "offen", datum: "2026-11-10" }, "2026-11-10")).toBe(false);
  });

  it("Erledigtes und Hinweise werden nicht überfällig", () => {
    expect(fristUeberfaellig({ status: "erledigt", datum: "2026-11-10" }, "2026-11-29")).toBe(false);
    expect(fristUeberfaellig({ status: "hinweis", datum: "2026-11-10" }, "2026-11-29")).toBe(false);
  });
});
