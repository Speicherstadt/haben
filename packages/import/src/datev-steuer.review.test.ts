import { describe, expect, it } from "vitest";
import { datevSalden, datevSteuerHinweise, datevYearSums } from "./index.ts";

/*
 * Review #2627. Beträge erfunden. Quelle: DATEV-Kontenrahmen 2026, SKR03 (Art.-Nr. 11174) und SKR04 (Art.-Nr. 11175):
 * „KU Keine Errechnung der Umsatzsteuer möglich“ (SKR03 S. 37, Zusatzfunktionen über einer Kontenklasse);
 * SKR03 KU 0600-0800, 0809, 0819-0963, 0968-0969, 0987-0989, 0996-0999 (S. 1), KU 1519-1709 und 1725-1868 (S. 6);
 * SKR04 KU 0050-0089 (S. 1), KU 1000-1179, 1200-1486, 1488-1899 (S. 3), KU 3300-3899 (S. 11).
 */

const b = (amount: number, side: "S" | "H", account: string, contraAccount: string, buKey = "") => ({ amount, side, account, contraAccount, buKey });

const salden = (rows: { account: string; saldo: number }[]) => Object.fromEntries(rows.map((r) => [r.account, r.saldo]));

describe("Steuerschlüssel gegenüber einem Konto ohne Umsatzsteuer (KU)", () => {
  // Büroeinrichtung (SKR03 0420, SKR04 0650) und aktive Rechnungsabgrenzung (SKR03 0980, SKR04 1900) sind keine KU-Konten;
  // Verbindlichkeiten aus L+L ohne Kontokorrent (SKR03 1610, SKR04 3310) und Kreditkartenabrechnung (SKR03 1730,
  // SKR04 3610) liegen in KU-Bereichen. Die Steuer kann DATEV also nur auf der Anlage bzw. der Abgrenzung errechnen.
  it.each([
    ["SKR03", "Büroeinrichtung an Verbindlichkeiten ohne Kontokorrent", "0420", "1610", "1576"],
    ["SKR03", "Aktive Rechnungsabgrenzung an Kreditkartenabrechnung", "0980", "1730", "1576"],
    ["SKR04", "Büroeinrichtung an Verbindlichkeiten ohne Kontokorrent", "0650", "3310", "1406"],
    ["SKR04", "Aktive Rechnungsabgrenzung an Kreditkartenabrechnung", "1900", "3610", "1406"],
  ] as const)("%s: %s mit BU 9 ergibt netto und 19 % Vorsteuer, ohne Hinweis", (kontenrahmen, _fall, konto, ku, vorsteuer) => {
    const stapel = [b(1_190, "S", konto, ku, "9")];
    expect(salden(datevSalden(stapel, kontenrahmen))).toEqual({ [konto]: 1_000, [vorsteuer]: 190, [ku]: -1_190 });
    expect(datevSteuerHinweise(stapel, kontenrahmen)).toEqual([]);
  });
});

describe("Gegenprobe: innergemeinschaftlicher Erwerb und § 13b mit 7 %", () => {
  // SKR03 S. 20: AV 3425-29 „Innergemeinschaftlicher Erwerb 19 % Vorsteuer und 19 % Umsatzsteuer“, AV 3420-24 mit 7 %;
  // S. 8 und 11: 1574/1774 (19 %), 1572/1772 (ohne Satz, für 7 %). S. 19: AV 3110 „Bauleistungen ... 7 % Vorsteuer und
  // 7 % Umsatzsteuer“; S. 8 und 11: 1578 „Abziehbare Vorsteuer nach § 13b UStG“, 1785 „Umsatzsteuer nach § 13b UStG“.
  // SKR04 wie in ACCOUNTS (@haben/core) und datev-automatikkonten.ts: 5425/5420, 1404/3804, 1402/3802; 5910, 1408/3835.
  it.each([
    ["SKR03", "3425", "1574", "1774", "1600", 19],
    ["SKR03", "3420", "1572", "1772", "1600", 7],
    ["SKR04", "5425", "1404", "3804", "3300", 19],
    ["SKR04", "5420", "1402", "3802", "3300", 7],
  ] as const)("%s: Erwerb über Automatikkonto %s: netto, Vorsteuer und Umsatzsteuer aus dem Erwerb", (kontenrahmen, konto, vst, ust, verb, satz) => {
    const stapel = [b(10_000, "H", "70001", konto)];
    const steuer = satz * 100;
    expect(salden(datevSalden(stapel, kontenrahmen))).toEqual({ [konto]: 10_000, [vst]: steuer, [ust]: -steuer, [verb]: -10_000 });
    expect(datevYearSums(stapel, kontenrahmen)).toEqual({ einnahmen: { net: 0, tax: 0 }, ausgaben: { net: 10_000, tax: 0 } });
  });

  it.each([
    ["SKR03", "3110", "1578", "1785", "1600"],
    ["SKR04", "5910", "1408", "3835", "3300"],
  ] as const)("%s: § 13b mit sieben Prozent über Automatikkonto %s", (kontenrahmen, konto, vst, ust, verb) => {
    const stapel = [b(10_000, "H", "70001", konto)];
    expect(salden(datevSalden(stapel, kontenrahmen))).toEqual({ [konto]: 10_000, [vst]: 700, [ust]: -700, [verb]: -10_000 });
  });
});

describe("Gegenprobe: Automatikkonto, das Haben nicht nachrechnet", () => {
  // SKR03 S. 19: AV 3066 „Einkauf Roh-, Hilfs- und Betriebsstoffe, innergemeinschaftlicher Erwerb ohne Vorsteuer und 7 %
  // Umsatzsteuer“; SKR04 5166 laut datev-automatikkonten.ts
  it.each([
    ["SKR03", "3066"],
    ["SKR04", "5166"],
  ] as const)("%s: Konto %s bleibt wie gebucht und ergibt einen Hinweis", (kontenrahmen, konto) => {
    const stapel = [b(10_700, "H", "70001", konto), b(5_350, "H", "70002", konto)];
    expect(salden(datevSalden(stapel, kontenrahmen))[konto]).toBe(16_050);
    expect(datevSteuerHinweise(stapel, kontenrahmen)).toEqual([expect.stringContaining(`Konto ${konto} in 2 Buchungen`)]);
  });
});
