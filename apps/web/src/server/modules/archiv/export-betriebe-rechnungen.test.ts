import { ACCOUNTS, taxIncluded } from "@haben/core";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, umgebung } from "../auswertungen/test-korrektur-ausbuchung.ts";
import { kost1Korrektur, LEHRE, minus, OHNE, PV, SIEBEN } from "../auswertungen/test-kost1-korrektur.ts";
import { betriebDerKennung, cent, einnahmenJeBetrieb, jahresarchiv, kostenstellenAbschnitt, zeilen, type Archiv } from "./test-export-betriebe.ts";

/** Verrechnung ohne Bankumsatz. Die IDs verbinden beide Seiten, „Paar“ verbindet die Zeilen miteinander. */
function pruefePaar(files: Archiv, id: string, gegen: string, betrag: string) {
  const verrechnungen = zeilen(files["rechnungen/verrechnungen.csv"]);
  expect(verrechnungen).toHaveLength(2);
  const a = verrechnungen.find((z) => z["Rechnungs-ID"] === id)!;
  const b = verrechnungen.find((z) => z["Rechnungs-ID"] === gegen)!;
  expect(a.Paar).toBeTruthy();
  expect(a["Gegenbeleg-ID"]).toBe(gegen);
  expect(b).toMatchObject({ Paar: a.Paar, "Gegenbeleg-ID": id, Datum: a.Datum });
  expect(a.Betrag).toBe(betrag);
  expect(b.Betrag).toBe(`-${betrag}`);
  expect(files["belege/verrechnungen.csv"]).toBeUndefined();
  const buchungen = zeilen(files["buchungen/journal.csv"]).filter((z) => z.Quelle === "Verrechnung");
  expect(buchungen.length).toBeGreaterThanOrEqual(2);
  expect(a).not.toHaveProperty("Verrechnungs-ID");
  expect(buchungen.every((z) => z.Datum === a.Datum)).toBe(true);
}

function erloeseNachKorrektur(files: Archiv, id: string, gegen: string, konto: string) {
  const rest: Record<string, number> = {};
  for (const z of zeilen(files["buchungen/journal.csv"])) {
    if (z.Konto !== konto || ![id, gegen].includes(z["Quell-ID"]!)) continue;
    const betrieb = betriebDerKennung(files, z.KOST1!)!;
    rest[betrieb] = (rest[betrieb] ?? 0) + cent(z.Haben!) - cent(z.Soll!);
  }
  return rest;
}

describe.skipIf(!testDatabaseUrl)("Verrechnete Korrekturen je Betrieb im Jahresarchiv (#4260)", { timeout: 60_000 }, () => {
  const u = umgebung();
  const { firma, rechnung, korrektur, zahle, verrechne, euer } = kost1Korrektur(u);

  it.each([
    { kontenrahmen: "SKR03", versteuerung: "ist" },
    { kontenrahmen: "SKR04", versteuerung: "soll" },
  ] as const)("$kontenrahmen, $versteuerung: Nach der Korrektur zählt nur die Zahlung auf den Rest", async (fall) => {
    await firma({ ...fall, leistung: null });
    const id = await rechnung([OHNE, LEHRE]);
    const gegen = await korrektur(id);
    const vorher = await euer();
    await verrechne(id, gegen, 11_900);
    expect(await euer()).toEqual(vorher);
    expect(await einnahmenJeBetrieb(2026)).toEqual({ PV: 0, LEHRE: 0 });
    await zahle(id, 11_900, "2026-09-22");
    const files = await jahresarchiv(2026);
    pruefePaar(files, id, gegen, "119,00");
    const rest = erloeseNachKorrektur(files, id, gegen, ACCOUNTS[fall.kontenrahmen].erloese[1900]);
    expect(rest).toEqual({ PV: 10_000, LEHRE: 0 });
    const [zahlung] = zeilen(files["bank/zuordnungen.csv"]);
    expect(zahlung!["Rechnungs-ID"]).toBe(id);
    expect(cent(zahlung!.Betrag!)).toBe(11_900);
    expect(await euer()).toEqual({ PV: [rest.PV, 1_900], LEHRE: [0, 0] });
    expect(await einnahmenJeBetrieb(2026)).toEqual({ PV: 11_900, LEHRE: 0 });
    expect(kostenstellenAbschnitt(files)).toContain(
      "Verrechnungen einer Rechnung mit ihrer Korrektur (rechnungen/verrechnungen.csv, ebenfalls Quelle „Verrechnung“, aber ohne Spalte für die Quell-ID): Es fließt kein Geld.",
    );
    expect(kostenstellenAbschnitt(files)).toContain("Spätere Zahlungen auf die Rechnung verteilt Haben über den Rest, der nach der Korrektur bleibt.");
  });

  // Aus der Rechnung fällt die Position von LEHRE zu 7 % ganz heraus. Bei Soll gehört die verbleibende Einnahme vollständig zu PV (19 %).
  // Vor der Korrektur verteilt sich die Zahlung auf 1.190 € und 107 € brutto. Die spätere Rate gleicht das schon vor der Verrechnung aus (#3962).
  it.each([
    { kind: "skonto", letzteZahlung: "vor", erwartet: { PV: [91_209, 17_330], LEHRE: [9_121, 638] } },
    { kind: "skonto", letzteZahlung: "nach", erwartet: { PV: [99_410, 18_888], LEHRE: [0, 0] } },
    { kind: "forderungsausfall", letzteZahlung: "vor", erwartet: { PV: [45_875, 8_716], LEHRE: [4_588, 321] } },
  ] as const)("$kind, letzte Zahlung $letzteZahlung der Korrektur: kein Zufluss durch die Verrechnung", async ({ kind, letzteZahlung, erwartet }) => {
    await firma({ kontenrahmen: "SKR04", versteuerung: "soll", leistung: null });
    const zurueck = { ...SIEBEN, kost1: "LEHRE" as const };
    const id = await rechnung([PV, zurueck]);
    await zahle(id, 59_500, "2026-09-05");
    if (kind === "skonto" && letzteZahlung === "vor") await zahle(id, 58_798, "2026-09-08");
    const gegen = await korrektur(id, [minus(zurueck)]);
    const amount = kind === "skonto" ? 702 : 59_500;
    await u.bank.writeOff(actor, { kind, invoiceId: id, amount, date: "2026-10-05" });
    if (letzteZahlung === "nach") await zahle(id, 58_798, "2026-10-06");
    const vorher = await euer();
    await verrechne(id, gegen, 10_700, "2026-11-02");
    const nachher = await euer();
    const files = await jahresarchiv(2026);
    pruefePaar(files, id, gegen, "107,00");
    const { erloese } = ACCOUNTS.SKR04;
    expect(erloeseNachKorrektur(files, id, gegen, erloese[1900])).toEqual({ PV: 100_000 });
    expect(erloeseNachKorrektur(files, id, gegen, erloese[700])).toEqual({ LEHRE: 0 });
    const [ausbuchung] = zeilen(files["bank/ausbuchungen.csv"]);
    expect(ausbuchung!["Rechnungs-ID"]).toBe(id);
    expect(cent(ausbuchung!.Betrag!)).toBe(amount);
    const bezahlt = zeilen(files["bank/zuordnungen.csv"])
      .filter((z) => z["Rechnungs-ID"] === id)
      .reduce((summe, z) => summe + cent(z.Betrag!), 0);
    expect(bezahlt + cent(ausbuchung!.Betrag!)).toBe(119_000);
    const ust = taxIncluded(bezahlt, 1900);
    expect(nachher).toEqual({ PV: [bezahlt - ust, ust], LEHRE: [0, 0] });
    expect(await einnahmenJeBetrieb(2026)).toEqual({ PV: bezahlt, LEHRE: 0 });
    expect(
      Object.values(vorher)
        .flat()
        .reduce((s, w) => s + w, 0),
    ).toBe(bezahlt);
    expect(vorher).toEqual(erwartet);
    expect(kostenstellenAbschnitt(files)).toContain(
      "Bei Skonto oder Forderungsausfall kann die Verrechnung die Zuordnung von Entgelt und Umsatzsteuer je Betrieb berichtigen.",
    );
  });
});
