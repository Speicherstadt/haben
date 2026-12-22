import { describe, expect, it } from "vitest";
import { einstellungenJahrHinweis, versteuerungAbweichung, versteuerungHinweis, versteuerungJahrHinweis } from "./sevdesk-versteuerung.ts";

/*
 * Versteuerung der übermittelten Voranmeldungen aus sevDesk gegen die Einstellung in Haben (#472). Zeiträume erfunden,
 * Form wie test-fixtures/sevdesk/buchhaltung-1.0/vat-report-zeitraeume.json nach mapSevVatReport.
 */

const report = (year: number, month: number | null, ist: boolean | null, submittedAt = `${year}-12-31`, corrected = false) => ({
  year,
  month,
  periodText: month == null ? "yearly 1" : month > 40 ? `quarterly ${month - 40}` : `monthly ${month}`,
  submittedAt: new Date(submittedAt),
  actualTaxation: ist,
  corrected,
  externalId: `vatreport/${year}-${month}-${corrected ? "b" : "a"}`,
});

const quartale = (year: number, ist: boolean) => [41, 42, 43, 44].map((m) => report(year, m, ist));
const monate = (year: number, ist: boolean, bis = 12) => Array.from({ length: bis }, (_, i) => report(year, i + 1, ist));

describe("Versteuerung aus sevDesk gegen Haben", () => {
  it("passt nach Ist und nach Soll ohne Hinweis", () => {
    expect(versteuerungAbweichung(quartale(2024, true), "ist")).toBeNull();
    expect(versteuerungAbweichung(quartale(2024, false), "soll")).toBeNull();
  });

  it("ohne Voranmeldung gibt es nichts zu vergleichen", () => {
    expect(versteuerungAbweichung([], "ist")).toBeNull();
    expect(versteuerungAbweichung([], "soll")).toBeNull();
  });

  it("Haben auf Soll, sevDesk nach Ist: fasst aufeinanderfolgende Zeiträume über den Wechsel von Quartal zu Monat zusammen", () => {
    const a = versteuerungAbweichung([...quartale(2024, true), ...monate(2025, true, 3)], "soll")!;
    expect(a).toMatchObject({ haben: "soll", sevdesk: "ist", zeitraeume: ["1. Quartal 2024 bis März 2025"], seitPassend: null });
    expect(versteuerungHinweis(a)).toContain("sevDesk hat nach Ist übermittelt, Haben steht auf Soll: 1. Quartal 2024 bis März 2025.");
    expect(versteuerungHinweis(a)).toContain("Haben stellt nichts selbst um.");
    expect(versteuerungJahrHinweis(a, 2024)).toBe(
      "In sevDesk nach Ist übermittelt: 1. Quartal 2024 bis 4. Quartal 2024. Haben rechnet nach Soll; die Umsatzsteuer je Monat kann dort von den Voranmeldungen abweichen.",
    );
    expect(versteuerungJahrHinweis(a, 2025)).toContain("Januar 2025 bis März 2025");
  });

  it("Wechsel zwischen Jahren: nennt nur die abweichenden Jahre und seit wann sevDesk wie Haben übermittelt", () => {
    const a = versteuerungAbweichung([...quartale(2023, false), ...quartale(2024, true), ...monate(2025, true, 2)], "ist")!;
    expect(a).toMatchObject({ haben: "ist", sevdesk: "soll", zeitraeume: ["1. Quartal 2023 bis 4. Quartal 2023"], seitPassend: "1. Quartal 2024" });
    expect(versteuerungHinweis(a)).toContain("Seit 1. Quartal 2024 übermittelt sevDesk wie Haben nach Ist.");
    expect(versteuerungJahrHinweis(a, 2023)).toContain("1. Quartal 2023 bis 4. Quartal 2023");
    expect(versteuerungJahrHinweis(a, 2024)).toBeNull();
    expect(versteuerungJahrHinweis(a, 2025)).toBeNull();
  });

  it("Wechsel ins Abweichende: der Hinweis nennt, ab wann sevDesk anders versteuert", () => {
    const a = versteuerungAbweichung([...quartale(2023, false), ...quartale(2024, true)], "soll")!;
    expect(a.zeitraeume).toEqual(["1. Quartal 2024 bis 4. Quartal 2024"]);
    expect(a.seitPassend).toBeNull();
    expect(versteuerungJahrHinweis(a, 2023)).toBeNull();
  });

  it("seit wann es passt, gilt auch über Lücken zwischen den Voranmeldungen", () => {
    const a = versteuerungAbweichung([report(2023, 42, false), report(2023, 44, true), report(2024, 4, true)], "ist")!;
    expect(a.seitPassend).toBe("4. Quartal 2023");
  });

  it("eine Lücke trennt die Spannen, damit kein Zeitraum ohne Voranmeldung als abweichend erscheint", () => {
    const a = versteuerungAbweichung([report(2023, 44, true), report(2024, 4, true), report(2024, 5, true)], "soll")!;
    expect(a.zeitraeume).toEqual(["4. Quartal 2023", "April 2024 bis Mai 2024"]);
  });

  it("je Zeitraum zählt die zuletzt übermittelte Voranmeldung, auch eine Berichtigung", () => {
    const erst = report(2024, 41, false, "2024-04-10");
    const berichtigt = report(2024, 41, true, "2024-06-01");
    expect(versteuerungAbweichung([berichtigt, erst], "ist")).toBeNull();
    expect(versteuerungAbweichung([erst, berichtigt], "soll")!.zeitraeume).toEqual(["1. Quartal 2024"]);
  });

  it("bei gleichem Zeitpunkt gilt die Berichtigung, gleich in welcher Reihenfolge die Zeilen kommen", () => {
    const erst = report(2024, 41, false, "2024-04-10");
    const berichtigt = report(2024, 41, true, "2024-04-10", true);
    expect(versteuerungAbweichung([berichtigt, erst], "ist")).toBeNull();
    expect(versteuerungAbweichung([erst, berichtigt], "ist")).toBeNull();
  });

  it("nennt die jüngste Voranmeldung die Versteuerung nicht, ist sie für den Zeitraum unbekannt", () => {
    const alt = report(2024, 41, false, "2024-04-10");
    const ohne = report(2024, 41, null, "2024-06-01", true);
    expect(versteuerungAbweichung([alt, ohne], "ist")).toBeNull();
    expect(versteuerungAbweichung([ohne], "soll")).toBeNull();
  });

  it("ein Zeitraum, den Haben nicht kennt, steht für sich", () => {
    const a = versteuerungAbweichung([report(2024, null, true), report(2024, 41, true)], "soll")!;
    expect(a.zeitraeume).toEqual(["2024 (yearly 1)", "1. Quartal 2024"]);
  });
});

describe("Einstellungen aus sevDesk gegen Haben (#3629)", () => {
  const change = (at: string, ist: boolean, kleinunternehmer = false, euer = true) => ({ at, ist, kleinunternehmer, euer });
  const haben = (versteuerung: "ist" | "soll", ku: (d: string) => boolean = () => false, bilanzAb = 9999) => ({
    versteuerung,
    kleinunternehmerAm: ku,
    gewinnermittlungImJahr: (y: number) => (y >= bilanzAb ? ("bilanz" as const) : ("euer" as const)),
  });

  it("schweigt, wenn alles passt oder kein Verlauf da ist", () => {
    expect(einstellungenJahrHinweis([change("2023-06-10T14:13:04+02:00", true)], 2024, haben("ist"))).toBeNull();
    expect(einstellungenJahrHinweis([], 2024, haben("soll"))).toBeNull();
  });

  it("zählt mehrere Änderungen an einem Tag als die letzte", () => {
    const changes = [change("2023-06-10T14:13:04+02:00", false), change("2023-11-26T00:49:57+01:00", true), change("2023-11-26T00:50:11+01:00", false)];
    expect(einstellungenJahrHinweis(changes, 2023, haben("ist"))).toContain("Versteuerung Soll (Haben: Ist)");
    expect(einstellungenJahrHinweis(changes, 2023, haben("soll"))).toBeNull();
  });

  it("nimmt bei einem Wechsel zum 01.01. den neuen Stand für das ganze Jahr", () => {
    const versteuerung = [change("2022-03-01T10:00:00+01:00", false), change("2024-01-01T00:00:00+01:00", true)];
    expect(einstellungenJahrHinweis(versteuerung, 2024, haben("ist"))).toBeNull();
    expect(einstellungenJahrHinweis(versteuerung, 2024, haben("soll"))).toContain("Versteuerung Ist (Haben: Soll)");
    expect(einstellungenJahrHinweis(versteuerung, 2023, haben("soll"))).toBeNull();
    const gewinnermittlung = [change("2022-03-01T10:00:00+01:00", true, false, true), change("2024-01-01T09:30:00+01:00", true, false, false)];
    expect(
      einstellungenJahrHinweis(
        gewinnermittlung,
        2024,
        haben("ist", () => false, 2024),
      ),
    ).toBeNull();
  });

  it("behält den Vorjahresstand bei einem Wechsel am 02.01.", () => {
    const changes = [change("2022-03-01T10:00:00+01:00", false), change("2024-01-02T10:00:00+01:00", true)];
    expect(einstellungenJahrHinweis(changes, 2024, haben("ist"))).toContain("Versteuerung Soll, ab 02.01.2024 Ist (Haben: Ist)");
  });

  it("nimmt für ein Jahr vor der ersten Änderung deren Stand, bei mehreren am ersten Tag den letzten", () => {
    const changes = [change("2023-06-10T14:13:04+02:00", false), change("2023-11-26T00:49:57+01:00", true)];
    expect(einstellungenJahrHinweis(changes, 2022, haben("ist"))).toContain("Versteuerung Soll (Haben: Ist)");
    expect(einstellungenJahrHinweis(changes, 2022, haben("soll"))).toBeNull();
    const amSelbenTag = [change("2023-06-10T14:13:04+02:00", false), change("2023-06-10T14:20:00+02:00", true)];
    expect(einstellungenJahrHinweis(amSelbenTag, 2022, haben("ist"))).toBeNull();
  });

  it("nennt Kleinunternehmer nach dem Stand in Haben am Tag", () => {
    const changes = [change("2022-01-01T00:00:00+01:00", false, true), change("2024-07-01T10:00:00+02:00", false, false)];
    expect(
      einstellungenJahrHinweis(
        changes,
        2024,
        haben("soll", (d) => d < "2024-07-01"),
      ),
    ).toBeNull();
    expect(einstellungenJahrHinweis(changes, 2024, haben("soll"))).toContain("Kleinunternehmer, ab 01.07.2024 regelbesteuert (Haben: regelbesteuert)");
    expect(
      einstellungenJahrHinweis(
        changes,
        2023,
        haben("soll", () => false),
      ),
    ).toContain("Kleinunternehmer (Haben: regelbesteuert)");
  });

  it("nennt die Gewinnermittlung, wenn Haben bilanziert und sevDesk auf EÜR stand", () => {
    const changes = [change("2022-01-01T00:00:00+01:00", true, false, true)];
    expect(
      einstellungenJahrHinweis(
        changes,
        2025,
        haben("ist", () => false, 2025),
      ),
    ).toContain("Gewinnermittlung EÜR (Haben: Bilanz)");
    expect(
      einstellungenJahrHinweis(
        changes,
        2024,
        haben("ist", () => false, 2025),
      ),
    ).toBeNull();
  });

  it("lässt die Versteuerung weg, wenn die Voranmeldungen sie schon nennen, und behält den Rest", () => {
    const changes = [change("2022-01-01T00:00:00+01:00", false, true)];
    const hinweis = einstellungenJahrHinweis(changes, 2024, haben("ist"), { ohneVersteuerung: true })!;
    expect(hinweis).not.toContain("Versteuerung");
    expect(hinweis).toContain("Kleinunternehmer (Haben: regelbesteuert)");
    expect(einstellungenJahrHinweis([change("2022-01-01T00:00:00+01:00", false)], 2024, haben("ist"), { ohneVersteuerung: true })).toBeNull();
  });

  it("behält einen Wechsel der Versteuerung im Jahr, auch wenn die Voranmeldungen abweichen", () => {
    const changes = [change("2022-01-01T00:00:00+01:00", false), change("2023-12-29T10:00:00+01:00", true)];
    expect(einstellungenJahrHinweis(changes, 2023, haben("ist"), { ohneVersteuerung: true })).toContain("Versteuerung Soll, ab 29.12.2023 Ist (Haben: Ist)");
  });

  it("erkennt Kleinunternehmer auch, wenn Haben und sevDesk an verschiedenen Tagen im Jahr wechseln", () => {
    const changes = [change("2022-01-01T00:00:00+01:00", false, true), change("2024-08-01T10:00:00+02:00", false, false)];
    expect(
      einstellungenJahrHinweis(
        changes,
        2024,
        haben("soll", (d) => d < "2024-07-01"),
      ),
    ).toContain("Kleinunternehmer, ab 01.08.2024 regelbesteuert (Haben: wechselt im Jahr)");
  });
});
