import { ACCOUNTS } from "@haben/core";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, saldo, umgebung } from "../auswertungen/test-korrektur-ausbuchung.ts";
import { BERICHTIGT, neuerSatz, NICHTS } from "../auswertungen/test-neuer-satz.ts";

/*
 * Eine Rechnungskorrektur berichtigt einen falschen Steuersatz und wird verrechnet (#3862, Beträge in test-neuer-satz.ts). Bei
 * Ist trägt die Zahlung dann 1.000,00 € zu 19 % und 100,00 € zu 7 % (§ 13 Abs. 1 Nr. 1 Buchst. b, § 17 Abs. 1 Satz 1 UStG),
 * nicht alles zu 19 %.
 */
describe.skipIf(!testDatabaseUrl)("Verrechnung einer Korrektur mit neuem Steuersatz (Postgres, #3862)", () => {
  const u = umgebung();
  const { beleg, rechnung, korrektur, verrechne, zahle, voranmeldung, kennzahlen, nichtFaellig, einnahmen } = neuerSatz(u);

  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    it(`${kontenrahmen}/ist: die Zahlung trägt beide Sätze, „Umsatzsteuer nicht fällig“ steht danach auf null`, async () => {
      await firma(u, { kontenrahmen, versteuerung: "ist" });
      const id = await rechnung();
      await verrechne(id, await korrektur(id));
      await zahle(id, 129_700, "2026-10-05");
      expect(await kennzahlen(9)).toEqual(NICHTS);
      expect(await kennzahlen(10)).toEqual(BERICHTIGT);
      expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
      expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 110_000, vereinnahmteUst: 19_700 });
    }, 60_000);

    it(`${kontenrahmen}/soll: Rechnung und Korrektur melden wie bisher, die Zahlung nichts`, async () => {
      await firma(u, { kontenrahmen, versteuerung: "soll" });
      const id = await rechnung();
      await verrechne(id, await korrektur(id));
      await zahle(id, 129_700, "2026-10-05");
      expect(await kennzahlen(9)).toEqual(BERICHTIGT);
      expect(await kennzahlen(10)).toEqual(NICHTS);
    }, 60_000);

    it(`${kontenrahmen}: Skonto und Forderungsausfall nach der Verrechnung mindern beide Sätze`, async () => {
      await firma(u, { kontenrahmen, versteuerung: "soll" });
      const id = await rechnung();
      await verrechne(id, await korrektur(id));
      // 2 % von 1.297,00 € = 25,94 €: 20,00 € + 3,80 € zu 19 % und 2,00 € + 0,14 € zu 7 %
      await u.bank.writeOff(actor, { kind: "skonto", invoiceId: id, date: "2026-10-05", amount: 2_594 });
      expect(await kennzahlen(10)).toEqual({ kz81: -2_000, tax81: -380, kz86: -200, tax86: -14 });
      await u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: id, date: "2026-11-05" });
      expect(await kennzahlen(11)).toEqual({ kz81: -98_000, tax81: -18_620, kz86: -9_800, tax86: -686 });
      expect(await saldo(u, [ACCOUNTS[kontenrahmen].ust[1900]])).toBe(0);
      expect(await saldo(u, [ACCOUNTS[kontenrahmen].ust[700]])).toBe(0);
    }, 60_000);
  }

  it("Ist: bar bezahlt, auch das Kassenbuch nennt beide Sätze; der Storno der Bareinnahme nimmt sie genau zurück", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await rechnung();
    await verrechne(id, await korrektur(id));
    const bar = await u.bank.createCashInvoiceEntry(actor, { invoiceId: id, date: "2026-10-05", amount: 129_700 }, "2026-10-05");
    expect(await kennzahlen(10)).toEqual(BERICHTIGT);
    expect(await u.bank.cashBookCsv(2026)).toMatch(/19 %.*7 %/);
    await u.bank.reverseCashEntry(actor, bar.id, "2026-10-06");
    expect(await kennzahlen(10)).toEqual(NICHTS);
  }, 60_000);

  it("Ist: Teilzahlung vor der Korrektur; ihr Monat bleibt, die Restzahlung berichtigt auf den richtigen Mix", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await rechnung();
    await zahle(id, 59_500, "2026-09-05");
    const september = { kz81: 50_000, tax81: 9_500, kz86: 0, tax86: 0 };
    expect(await kennzahlen(9)).toEqual(september);
    await verrechne(id, await korrektur(id));
    await zahle(id, 70_200, "2026-10-05");
    expect(await kennzahlen(9)).toEqual(september);
    expect(await kennzahlen(10)).toEqual({ kz81: 50_000, tax81: 9_500, kz86: 10_000, tax86: 700 });
    expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
  }, 60_000);

  it("Ist: nach dem Aufheben der Verrechnung bleibt die Zahlung wie gebucht", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await rechnung();
    const verrechnung = await verrechne(id, await korrektur(id));
    await zahle(id, 64_850, "2026-10-05");
    const haelfte = { kz81: 50_000, tax81: 9_500, kz86: 5_000, tax86: 350 };
    expect(await kennzahlen(10)).toEqual(haelfte);
    const { reverseInvoiceSettlement } = await import("./verrechnung.ts");
    await reverseInvoiceSettlement(actor, verrechnung, "2026-11-02", "doch nicht");
    expect(await kennzahlen(10)).toEqual(haelfte);
    expect(await kennzahlen(11)).toEqual(NICHTS);
  }, 60_000);

  it("Ist: die Korrektur stellt die ganze Rechnung auf 7 % um", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await beleg([{ netto: 10_000, satz: 1900 }], "2026-09-01");
    await verrechne(id, await korrektur(id));
    await zahle(id, 10_700, "2026-10-05");
    expect(await kennzahlen(10)).toEqual({ kz81: 0, tax81: 0, kz86: 10_000, tax86: 700 });
    expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
  }, 60_000);

  it("Ist: die Korrektur stellt eine Position auf 0 %; ihr Entgelt steht ohne Steuer in Kz 87", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await rechnung();
    await verrechne(id, await korrektur(id, 0), 1_900);
    await zahle(id, 129_000, "2026-10-05");
    expect(await voranmeldung(10)).toMatchObject({ kz81: 100_000, tax81: 19_000, kz86: 0, kz87: 10_000 });
    expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
    expect((await einnahmen()).vereinnahmteUst).toBe(19_000);
    expect(Object.values(await einnahmen()).reduce((summe, betrag) => summe + betrag, 0)).toBe(129_000);
  }, 60_000);

  it("Gesamtumsatz (§ 19 Abs. 2 UStG) zählt das Entgelt beider Sätze", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await rechnung();
    await verrechne(id, await korrektur(id));
    await zahle(id, 129_700, "2026-10-05");
    const { gesamtumsatzForYear } = await import("../auswertungen/gesamtumsatz.ts");
    expect((await gesamtumsatzForYear(2026)).included).toBe(110_000);
  }, 60_000);

  it("Gesamtumsatz: fällt durch die Korrektur ein Satz weg, zählt das gebuchte Entgelt, nicht der Anteil an der vollen Rechnung (#877)", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await beleg(
      [
        { netto: 100_000, satz: 1900 },
        { netto: 10_000, satz: 700 },
      ],
      "2026-09-01",
    );
    await verrechne(id, await beleg([{ netto: -10_000, satz: 700 }], "2026-09-10", id), 10_700);
    await zahle(id, 119_000, "2026-10-05");
    expect(await kennzahlen(10)).toEqual({ ...NICHTS, kz81: 100_000, tax81: 19_000 });
    const { gesamtumsatzForYear } = await import("../auswertungen/gesamtumsatz.ts");
    expect((await gesamtumsatzForYear(2026)).included).toBe(100_000);
  }, 60_000);
});
