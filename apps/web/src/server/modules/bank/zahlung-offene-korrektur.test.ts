import { ACCOUNTS } from "@haben/core";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, saldo, umgebung } from "../auswertungen/test-korrektur-ausbuchung.ts";
import { neuerSatz } from "../auswertungen/test-neuer-satz.ts";

// #3962: 1.000 € zu 19 % und 100 € zu 7 %, von denen die Korrektur 50 € zurücknimmt.
// 2 % Skonto mindern beide verbleibenden Entgelte gleich, unabhängig vom Zeitpunkt der Verrechnung.
const REST = 124_350;
const ZAHLUNG = REST - 2_487;

describe.skipIf(!testDatabaseUrl)("Zahlung bei offener Korrektur (Postgres, #3962)", () => {
  const u = umgebung();
  const { beleg, zahle, verrechne, nichtFaellig, kennzahlen, einnahmen, genannt } = neuerSatz(u);

  async function offen(leistung = false) {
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

  it.each([
    { kontenrahmen: "SKR03", versteuerung: "ist", weg: "bank", leistung: false },
    { kontenrahmen: "SKR04", versteuerung: "ist", weg: "kasse", leistung: true },
    { kontenrahmen: "SKR03", versteuerung: "soll", weg: "kasse", leistung: false },
    { kontenrahmen: "SKR04", versteuerung: "soll", weg: "bank", leistung: true },
  ] as const)(
    "$kontenrahmen/$versteuerung, $weg: erst zahlen, dann verrechnen und Skonto buchen",
    async ({ kontenrahmen, versteuerung, weg, leistung }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const { id, korrektur } = await offen(leistung);
      if (weg === "bank") await zahle(id, ZAHLUNG, "2026-09-11");
      else await u.bank.createCashInvoiceEntry(actor, { invoiceId: id, date: "2026-09-11", amount: ZAHLUNG }, "2026-09-12");
      if (versteuerung === "ist") expect(await kennzahlen(9)).toEqual({ kz81: 98_000, tax81: 18_620, kz86: 4_900, tax86: 343 });
      await verrechne(id, korrektur, 5_350);
      await u.bank.writeOff(actor, { kind: "skonto", invoiceId: id, date: "2026-09-16" });
      expect(await kennzahlen(9)).toEqual({ kz81: 98_000, tax81: 18_620, kz86: 4_900, tax86: 343 });
      expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
      const a = ACCOUNTS[kontenrahmen];
      expect(await saldo(u, [a.ust[1900]])).toBe(18_620);
      expect(await saldo(u, [a.ust[700]])).toBe(343);
      expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 102_900, vereinnahmteUst: 18_963 });
      expect(await genannt()).toEqual([]);
    },
    60_000,
  );

  it("verteilt auch den letzten Cent bis zum korrigierten Rest vor der Verrechnung nach dem Rest", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const { id, korrektur } = await offen();
    await zahle(id, 50_000, "2026-09-11");
    await zahle(id, REST - 50_000, "2026-09-12");
    expect(await kennzahlen(9)).toEqual({ kz81: 100_000, tax81: 19_000, kz86: 5_000, tax86: 350 });
    await verrechne(id, korrektur, 5_350);
    expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
    expect(await genannt()).toEqual([]);
  }, 60_000);

  it("wechselt beim Überschreiten des Rests zur vollen Rechnung und berichtigt erst mit der Erstattung", async () => {
    await firma(u, { kontenrahmen: "SKR04", versteuerung: "ist" });
    const { id, korrektur } = await offen();
    await zahle(id, REST, "2026-09-11");
    await zahle(id, 5_350, "2026-09-12");
    expect(await kennzahlen(9)).toEqual({ kz81: 100_000, tax81: 19_000, kz86: 10_000, tax86: 700 });
    await zahle(korrektur, -5_350, "2026-10-01");
    expect(await kennzahlen(10)).toEqual({ kz81: 0, tax81: 0, kz86: -5_000, tax86: -350 });
    expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
    expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 105_000, vereinnahmteUst: 19_350 });
    expect(await genannt()).toEqual([]);
  }, 60_000);
});
