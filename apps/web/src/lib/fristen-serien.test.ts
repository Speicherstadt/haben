import { expect, test } from "vitest";
import { fristenSerien } from "./fristen-serien.ts";

const frist = (art: string, titel: string) => ({ art, titel });
const ustva = (zeitraum: string) => frist("ustva", `Umsatzsteuer-Voranmeldung ${zeitraum}`);
const titel = (fristen: ReturnType<typeof frist>[]) => fristenSerien(fristen).map((f) => ("fristen" in f ? `${f.titel} (${f.fristen.length})` : f.titel));

test("gleiche Termine werden eine Serie an der Stelle des ersten, anderes bleibt einzeln", () => {
  expect(titel([ustva("Januar 2027"), ustva("Februar 2027"), frist("erklaerung", "Anlage EÜR 2026"), ustva("März 2027")])).toEqual([
    "Umsatzsteuer-Voranmeldung Januar bis März 2027 (3)",
    "Anlage EÜR 2026",
  ]);
});

test("über den Jahreswechsel nennt die Spanne beide Jahre, auch bei Quartalen", () => {
  expect(titel([ustva("Dezember 2020"), ustva("Januar 2021"), ustva("Februar 2021")])).toEqual([
    "Umsatzsteuer-Voranmeldung Dezember 2020 bis Februar 2021 (3)",
  ]);
  const zm = ["4. Quartal 2026", "1. Quartal 2027", "2. Quartal 2027"].map((q) => frist("zm", `Zusammenfassende Meldung ${q}`));
  expect(titel(zm)).toEqual(["Zusammenfassende Meldung 4. Quartal 2026 bis 2. Quartal 2027 (3)"]);
});

test("jährliche Lohnsteuer-Anmeldungen ohne Lücke nennen die Spanne", () => {
  const lsta = (z: string) => frist("lsta", `Lohnsteuer-Anmeldung ${z}`);
  expect(titel([lsta("Kalenderjahr 2024"), lsta("Kalenderjahr 2025"), lsta("Kalenderjahr 2026")])).toEqual([
    "Lohnsteuer-Anmeldung Kalenderjahr 2024 bis Kalenderjahr 2026 (3)",
  ]);
});

test("fehlt ein Zeitraum dazwischen, behauptet der Titel keine durchgehende Spanne", () => {
  expect(titel([ustva("Januar 2027"), ustva("März 2027"), ustva("November 2027")])).toEqual(["Umsatzsteuer-Voranmeldung ab Januar 2027 (3)"]);
  expect(titel([ustva("4. Quartal 2026"), ustva("Januar 2027"), ustva("Februar 2027")])).toEqual(["Umsatzsteuer-Voranmeldung ab 4. Quartal 2026 (3)"]);
});

test("zwei Termine und Berichtigungen bleiben einzeln", () => {
  expect(titel([ustva("Januar 2027"), ustva("Februar 2027")])).toHaveLength(2);
  const lsta = (z: string) => frist("lsta", `Lohnsteuer-Anmeldung ${z}`);
  expect(titel([lsta("Januar 2027 (Berichtigung)"), lsta("Februar 2027"), lsta("März 2027"), lsta("April 2027")])).toEqual([
    "Lohnsteuer-Anmeldung Januar 2027 (Berichtigung)",
    "Lohnsteuer-Anmeldung Februar bis April 2027 (3)",
  ]);
});

test("Vorauszahlungen werden je Steuer eine Serie, damit sie die Abgabefristen nicht verdrängen (#4380)", () => {
  const vz = (steuer: string, ...nummern: string[]) => nummern.map((n) => frist("vorauszahlung", `${steuer}-Vorauszahlung ${n}`));
  const gewst = vz("Gewerbesteuer", "1/2027", "2/2027", "3/2027", "4/2027");
  const kst = vz("Körperschaftsteuer", "4/2026", "1/2027", "2/2027");
  expect(titel([gewst[0]!, kst[0]!, ...gewst.slice(1), ...kst.slice(1)])).toEqual([
    "Gewerbesteuer-Vorauszahlung 1 bis 4/2027 (4)",
    "Körperschaftsteuer-Vorauszahlung 4/2026 bis 2/2027 (3)",
  ]);
});
