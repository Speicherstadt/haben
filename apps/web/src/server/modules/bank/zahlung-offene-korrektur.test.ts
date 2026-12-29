import { ACCOUNTS } from "@haben/core";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { paarweise } from "../../test-kombinationen.ts";
import { actor, firma, saldo, umgebung } from "../auswertungen/test-korrektur-ausbuchung.ts";
import { neuerSatz } from "../auswertungen/test-neuer-satz.ts";
import { FAELLE, offeneKorrektur, REST, ZAHLUNG } from "../auswertungen/test-zahlung-korrektur.ts";

describe.skipIf(!testDatabaseUrl)("Zahlung bei offener Korrektur (Postgres, #3962)", () => {
  const u = umgebung();
  const { beleg, zahle, verrechne, nichtFaellig, kennzahlen, einnahmen, genannt } = neuerSatz(u);

  it.each(paarweise(FAELLE))(
    "$kontenrahmen/$versteuerung, $weg: erst zahlen, dann verrechnen und Skonto buchen",
    async ({ kontenrahmen, versteuerung, weg, leistung }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const { id, korrektur } = await offeneKorrektur(u, leistung);
      if (weg === "bank") await zahle(id, ZAHLUNG, "2026-09-11");
      else await u.bank.createCashInvoiceEntry(actor, { invoiceId: id, date: "2026-09-11", amount: ZAHLUNG }, "2026-09-12");
      if (versteuerung === "ist") expect(await kennzahlen(9)).toEqual({ kz81: 98_000, tax81: 18_620, kz86: 4_900, tax86: 343 });
      expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 102_900, vereinnahmteUst: 18_963 });
      expect(await genannt()).toEqual([]);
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
    const { id, korrektur } = await offeneKorrektur(u);
    await zahle(id, 50_000, "2026-09-11");
    await zahle(id, REST - 50_000, "2026-09-12");
    expect(await kennzahlen(9)).toEqual({ kz81: 100_000, tax81: 19_000, kz86: 5_000, tax86: 350 });
    await verrechne(id, korrektur, 5_350);
    expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
    expect(await genannt()).toEqual([]);
  }, 60_000);

  it("lässt einen ganz zurückgenommenen Satz schon bei der ersten Zahlung weg", async () => {
    await firma(u, { kontenrahmen: "SKR04", versteuerung: "ist" });
    const { id } = await offeneKorrektur(u);
    await beleg([{ netto: -5_000, satz: 700 }], "2026-09-11", id);
    await zahle(id, 119_000, "2026-09-12");
    expect(await kennzahlen(9)).toEqual({ kz81: 100_000, tax81: 19_000, kz86: 0, tax86: 0 });
    expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 100_000, vereinnahmteUst: 19_000 });
    expect(await genannt()).toEqual([]);
  }, 60_000);

  it("zieht eine teilweise verrechnete Korrektur nur einmal ab", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const { id, korrektur } = await offeneKorrektur(u);
    await verrechne(id, korrektur, 2_675);
    await zahle(id, REST, "2026-09-16");
    expect(await kennzahlen(9)).toEqual({ kz81: 100_000, tax81: 19_000, kz86: 5_000, tax86: 350 });
    expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
    expect(await genannt()).toEqual([]);
  }, 60_000);

  it.each(FAELLE.filter((f) => f.weg === "bank"))(
    "$kontenrahmen/$versteuerung: Storno vor der Verrechnung nimmt genau die gezahlten Anteile zurück",
    async ({ kontenrahmen, versteuerung, leistung }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const { id } = await offeneKorrektur(u, leistung);
      await zahle(id, REST, "2026-09-11");
      const storno = await u.invoices.cancelInvoice(actor, id, "2026-09-14");
      await zahle(storno.id, -REST, "2026-09-15");
      expect(await kennzahlen(9)).toEqual({ kz81: 0, tax81: 0, kz86: 0, tax86: 0 });
      expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
      expect(await einnahmen()).toEqual({});
      expect(await genannt()).toEqual([]);
    },
    60_000,
  );

  it.each(["ist", "soll"] as const)(
    "%s: beim Storno vor der Verrechnung bleibt ein ganz zurückgenommener Satz auch im Anzahlungsplan bei null",
    async (versteuerung) => {
      await firma(u, { kontenrahmen: "SKR04", versteuerung });
      const { id } = await offeneKorrektur(u, true);
      await beleg([{ netto: -5_000, satz: 700 }], "2026-09-11", id, { serviceFrom: "2026-09-01" });
      await zahle(id, 119_000, "2026-09-12");
      const storno = await u.invoices.cancelInvoice(actor, id, "2026-09-14");
      await zahle(storno.id, -119_000, "2026-09-15");
      expect(await kennzahlen(9)).toEqual({ kz81: 0, tax81: 0, kz86: 0, tax86: 0 });
      expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
      expect(await einnahmen()).toEqual({});
      expect(await genannt()).toEqual([]);
    },
    60_000,
  );

  it("zählt oberhalb des Rests nur die bereits verrechnete Hälfte der Korrektur", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const { id, korrektur } = await offeneKorrektur(u);
    await verrechne(id, korrektur, 2_675);
    await zahle(id, REST + 2_675, "2026-09-16");
    expect(await kennzahlen(9)).toEqual({ kz81: 100_000, tax81: 19_000, kz86: 7_500, tax86: 525 });
    expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 107_500, vereinnahmteUst: 19_525 });
    await zahle(korrektur, -2_675, "2026-10-01");
    expect(await kennzahlen(10)).toEqual({ kz81: 0, tax81: 0, kz86: -2_500, tax86: -175 });
    expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
    expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 105_000, vereinnahmteUst: 19_350 });
    expect(await genannt()).toEqual([]);
  }, 60_000);

  it("wechselt beim Überschreiten des Rests zur vollen Rechnung und berichtigt erst mit der Erstattung", async () => {
    await firma(u, { kontenrahmen: "SKR04", versteuerung: "ist" });
    const { id, korrektur } = await offeneKorrektur(u);
    await zahle(id, REST, "2026-09-11");
    await zahle(id, 1, "2026-09-12");
    // 197,00 € × 1.243,51 / 1.297 = 188,88 €. Die letzte Zahlung ergänzt das bereits Erfasste.
    expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 105_463, vereinnahmteUst: 18_888 });
    await zahle(id, 5_349, "2026-09-13");
    expect(await kennzahlen(9)).toEqual({ kz81: 100_000, tax81: 19_000, kz86: 10_000, tax86: 700 });
    await zahle(korrektur, -5_350, "2026-10-01");
    expect(await kennzahlen(10)).toEqual({ kz81: 0, tax81: 0, kz86: -5_000, tax86: -350 });
    expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
    expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 105_000, vereinnahmteUst: 19_350 });
    expect(await genannt()).toEqual([]);
  }, 60_000);
});
