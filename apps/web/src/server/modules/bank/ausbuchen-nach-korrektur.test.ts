import { describe, expect, it } from "vitest";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import {
  actor,
  firma,
  gebuchteAnteile,
  korrektur,
  korrekturEntwurf,
  pruefeInvarianten,
  rechnung,
  umgebung,
} from "../auswertungen/test-korrektur-ausbuchung.ts";
import { testDatabaseUrl } from "../../test-db.ts";

/*
 * Ausbuchen nach einer Rechnungskorrektur (#2136): Skonto und Forderungsausfall dürfen zusammen höchstens den Bruttostand
 * aus Rechnung und festgeschriebenen Korrekturen erreichen. Die Korrektur hat das Entgelt schon gemindert (§ 17 Abs. 1 UStG),
 * der Forderungsausfall (§ 17 Abs. 2 Nr. 1 UStG) darf es nicht noch einmal mindern. Die andere Reihenfolge, erst ausbuchen
 * und dann korrigieren, deckelt #2125.
 */
describe.skipIf(!testDatabaseUrl)("Ausbuchen nach einer Rechnungskorrektur (Postgres, #2136)", () => {
  const u = umgebung();

  /**
   * Rechnung 119,00 € (100,00 € netto zu 19 %) mit festgeschriebener, nicht verrechneter Korrektur über −11,90 €. Runde Werte,
   * weil Haben die Steuer einer Korrektur aus dem Gesamtstand rechnet: 159,00 € und −14,71 € netto ergäben −17,51 €
   */
  async function mitKorrektur() {
    const r = await rechnung(u, [{ netto: 10_000, satz: 1900 }]);
    await korrektur(u, r.id, [{ netto: -1_000, satz: 1900 }], { datum: "2026-09-10" });
    return r;
  }
  const ausgebucht = async (id: string) => (await gebuchteAnteile(u, id)).amount;

  it.each([
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const)(
    "%s/%s: Forderungsausfall ohne Betrag bucht nur den Stand nach der Korrektur aus (107,10 €, nicht 119,00 €)",
    async (kontenrahmen, versteuerung) => {
      await firma(u, { kontenrahmen, versteuerung });
      const r = await mitKorrektur();
      expect(await u.bank.ausbuchbarerRest(r.id)).toMatchObject({ offen: 11_900, rest: 10_710 });
      await u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: r.id, date: "2026-10-15" });
      expect(await ausgebucht(r.id)).toBe(10_710);
      await pruefeInvarianten(u, r.id);
    },
    60_000,
  );

  it("mit Betrag über dem Stand nach der Korrektur: abgewiesen, die Meldung nennt den möglichen Betrag; Skonto ebenso", async () => {
    const r = await mitKorrektur();
    await expect(u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: r.id, date: "2026-10-15", amount: 10_711 })).rejects.toThrow(/107,10/);
    await expect(u.bank.writeOff(actor, { kind: "skonto", invoiceId: r.id, date: "2026-10-15", amount: 11_000 })).rejects.toThrow(/107,10/);
    await u.bank.writeOff(actor, { kind: "skonto", invoiceId: r.id, date: "2026-10-15", amount: 10_710 });
    expect(await ausgebucht(r.id)).toBe(10_710);
    await pruefeInvarianten(u, r.id);
  }, 60_000);

  it("zwei Korrekturen und eine teilweise Ausbuchung davor: der Rest nach allen zählt", async () => {
    const r = await rechnung(u, [{ netto: 10_000, satz: 1900 }]);
    await u.bank.writeOff(actor, { kind: "skonto", invoiceId: r.id, date: "2026-09-05", amount: 2_000 });
    await korrektur(u, r.id, [{ netto: -1_000, satz: 1900 }], { datum: "2026-09-10" }); // −11,90
    await korrektur(u, r.id, [{ netto: -500, satz: 1900 }], { datum: "2026-09-12" }); // −5,95
    // 119,00 − 20,00 Skonto − 11,90 − 5,95
    expect((await u.bank.ausbuchbarerRest(r.id)).rest).toBe(8_115);
    await u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: r.id, date: "2026-10-15" });
    expect(await ausgebucht(r.id)).toBe(10_115);
    await pruefeInvarianten(u, r.id);
  }, 60_000);

  it("eine aufgehobene Ausbuchung zählt nicht, auch nicht ihre Gegenzeile", async () => {
    const r = await rechnung(u, [{ netto: 10_000, satz: 1900 }]);
    await u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: r.id, date: "2026-09-05", amount: 5_000 });
    const [w] = await u.sql`select id from write_offs where invoice_id = ${r.id} and reverses_id is null`;
    await u.bank.reverseWriteOff(actor, (w as { id: string }).id, "2026-09-08");
    await korrektur(u, r.id, [{ netto: -1_000, satz: 1900 }], { datum: "2026-09-10" });
    await u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: r.id, date: "2026-10-15" });
    expect(await ausgebucht(r.id)).toBe(10_710);
    await pruefeInvarianten(u, r.id);
  }, 60_000);

  it("zwei Steuersätze: die Ausbuchung verteilt sich auf den Rest je Satz nach der Korrektur, kein Satz wird doppelt gemindert", async () => {
    // 100,00 € zu 19 % und 100,00 € zu 7 % (226,00 €); Korrektur nur zu 19 % über −50,00 € netto (−59,50 €)
    const r = await rechnung(u, [
      { netto: 10_000, satz: 1900 },
      { netto: 10_000, satz: 700 },
    ]);
    await korrektur(u, r.id, [{ netto: -5_000, satz: 1900 }], { datum: "2026-09-10" });
    await u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: r.id, date: "2026-10-15" });
    const { amount, shares } = await gebuchteAnteile(u, r.id);
    expect(amount).toBe(16_650);
    expect(shares.get(1900)).toEqual({ base: 5_000, tax: 950 });
    expect(shares.get(700)).toEqual({ base: 10_000, tax: 700 });
    await pruefeInvarianten(u, r.id);
  }, 60_000);

  it("eine Korrektur mit einem Satz, den die Rechnung nicht hat: Ausbuchen abgewiesen, wie Skonto nach Korrektur im Bankabgleich", async () => {
    const r = await rechnung(u, [{ netto: 10_000, satz: 1900 }]);
    await korrektur(u, r.id, [{ netto: -1_000, satz: 700 }], { datum: "2026-09-10" });
    await expect(u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: r.id, date: "2026-10-15" })).rejects.toThrow(/Steuersatz/);
    expect(await ausgebucht(r.id)).toBe(0);
  }, 60_000);

  it("beide Reihenfolgen: erst Korrektur, dann Ausbuchen gedeckelt; erst Ausbuchen, dann Korrektur abgewiesen (#2125)", async () => {
    const a = await mitKorrektur();
    await u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: a.id, date: "2026-10-15" });
    expect(await ausgebucht(a.id)).toBe(10_710);
    await pruefeInvarianten(u, a.id);

    const b = await rechnung(u, [{ netto: 10_000, satz: 1900 }]);
    await u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: b.id, date: "2026-10-15" });
    const entwurf = await korrekturEntwurf(u, b.id, [{ netto: -1_000, satz: 1900 }], { datum: "2026-10-20" });
    await expect(u.invoices.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand)).rejects.toThrow(/ausgebucht/);
    await pruefeInvarianten(u, b.id);
  }, 60_000);

  it("gleichzeitig Korrektur festschreiben und ausbuchen: beide sperren die Rechnung, kein Entgelt wird doppelt gemindert", async () => {
    for (let lauf = 0; lauf < 3; lauf++) {
      const r = await rechnung(u, [{ netto: 10_000, satz: 1900 }]);
      const entwurf = await korrekturEntwurf(u, r.id, [{ netto: -1_000, satz: 1900 }], { datum: "2026-10-20" });
      const [fest, aus] = await Promise.allSettled([
        u.invoices.finalizeInvoice(actor, entwurf.id, kleinunternehmerStand),
        u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: r.id, date: "2026-10-15" }),
      ]);
      expect(aus.status, `Lauf ${lauf}`).toBe("fulfilled");
      // Kam die Korrektur zuerst, bucht das Ausbuchen den Rest danach aus; sonst weist der Deckel die Korrektur ab
      expect(await ausgebucht(r.id)).toBe(fest.status === "fulfilled" ? 10_710 : 11_900);
      await pruefeInvarianten(u, r.id);
    }
  }, 120_000);
});
