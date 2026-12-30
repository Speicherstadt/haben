import type { Umgebung } from "./test-korrektur-ausbuchung.ts";
import { neuerSatz } from "./test-neuer-satz.ts";

// #3962: 1.000 € zu 19 % und 100 € zu 7 %, von denen die Korrektur 50 € zurücknimmt.
// 2 % Skonto mindern beide verbleibenden Entgelte gleich, unabhängig vom Zeitpunkt der Verrechnung.
export const SKONTO = 2_487;
export const REST = 124_350;
export const ZAHLUNG = REST - SKONTO;

export const FAELLE = (["SKR03", "SKR04"] as const).flatMap((kontenrahmen) =>
  (["ist", "soll"] as const).flatMap((versteuerung) =>
    (["bank", "kasse"] as const).map((weg) => ({ kontenrahmen, versteuerung, weg, leistung: kontenrahmen === "SKR04" })),
  ),
);

export async function offeneKorrektur(u: Umgebung, leistung = false) {
  const { beleg } = neuerSatz(u);
  const angaben = leistung ? { serviceFrom: "2026-09-01" } : {};
  const id = await beleg(
    [
      { netto: 100_000, satz: 1900 },
      { netto: 10_000, satz: 700 },
    ],
    "2026-09-01",
    undefined,
    angaben,
  );
  const korrektur = await beleg([{ netto: -5_000, satz: 700 }], "2026-09-10", id, angaben);
  return { id, korrektur };
}
