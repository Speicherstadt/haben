import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { bausteine } from "./test-altfall-verrechnung.ts";
import { actor, firma, umgebung } from "./test-korrektur-ausbuchung.ts";

/*
 * Soll, 1.000,00 € zu 19 % und 100,00 € zu 7 %; Korrektur der 7 % noch offen, Skonti 2025, 2025 abgeschlossen. Die Verrechnung
 * 2026 stellt die Skonti auf 19 % um (Nachbuchung an ihrem Tag). Danach wird sie aufgehoben oder in Teilen fortgesetzt.
 * docs/rechnungen-korrigieren.md: „Aufgehoben wird … mit Datum und Grund, gebucht am Tag der Aufhebung.“
 */
describe.skipIf(!testDatabaseUrl)("Altfall #3820: Nachbuchung und spätere Verrechnungen (Postgres)", () => {
  const u = umgebung();
  const b = bausteine(u);
  const verprobung = async () => {
    const { abgleichJahr, abweichungen } = await import("./abgleich.ts");
    return abweichungen((await abgleichJahr(2026, "2026-12-23", undefined, new Map())).zeilen).map(
      (z) => `${z.zeitraum} ${z.posten}: ${z.journal} statt ${z.quelle}`,
    );
  };
  async function skonti(anzahl: number, betrag: number, rechtsform: "einzelunternehmen" | "gmbh" = "einzelunternehmen") {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll", rechtsform });
    const id = await b.rechnung(
      [
        { netto: 100_000, satz: 1900 },
        { netto: 10_000, satz: 700 },
      ],
      { datum: "2025-01-10" },
    );
    const korrektur = await b.korrigieren(id, 700, 10_000, "2025-02-10");
    for (let i = 0; i < anzahl; i++)
      await u.bank.writeOff(actor, { kind: "skonto", invoiceId: id, date: `2025-${String(3 + i).padStart(2, "0")}-05`, amount: betrag });
    await b.abschliessen(2025);
    return { id, korrektur };
  }
  const monat = (m: string) => b.salden(`2026-${m}-01`, `2026-${m}-28`);

  for (const [anzahl, betrag] of [
    [1, 2_380],
    [8, 1_386],
    [8, 1_043],
  ] as const) {
    it(`${anzahl} Skonto/Skonti zu ${betrag}: Aufheben im Februar ändert den Januar nicht, keine Verprobungsbefunde`, { timeout: 60_000 }, async () => {
      const { id, korrektur } = await skonti(anzahl, betrag);
      const v = await b.verrechnen(id, korrektur, 10_700, "2026-01-15");
      expect.soft(await verprobung(), "nach der Verrechnung").toEqual([]);
      const januar = await monat("01");
      const { reverseInvoiceSettlement } = await import("../rechnungen/verrechnung.ts");
      await reverseInvoiceSettlement(actor, v, "2026-02-15");
      expect.soft(await verprobung(), "nach dem Aufheben").toEqual([]);
      expect.soft((await monat("01")).ust19, "Januar 19 %").toBe(januar.ust19);
    });
    it(`${anzahl} zu ${betrag}: zwei Korrekturen, die zweite im Februar verrechnet`, { timeout: 60_000 }, async () => {
      await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
      const id = await b.rechnung(
        [
          { netto: 100_000, satz: 1900 },
          { netto: 10_000, satz: 700 },
        ],
        { datum: "2025-01-10" },
      );
      const erste = await b.korrigieren(id, 700, 6_000, "2025-02-10");
      const zweite = await b.korrigieren(id, 700, 4_000, "2025-02-20");
      for (let i = 0; i < anzahl; i++)
        await u.bank.writeOff(actor, { kind: "skonto", invoiceId: id, date: `2025-${String(3 + i).padStart(2, "0")}-05`, amount: betrag });
      await b.abschliessen(2025);
      await b.verrechnen(id, erste, 6_420, "2026-01-15");
      const januar = await monat("01");
      expect.soft(await verprobung(), "nach der ersten").toEqual([]);
      await b.verrechnen(id, zweite, 4_280, "2026-02-15");
      expect.soft(await verprobung(), "nach der zweiten").toEqual([]);
      expect.soft((await monat("01")).ust19, "Januar 19 %").toBe(januar.ust19);
      expect.soft((await b.salden()).ust7).toBe(0);
    });
    it(`${anzahl} zu ${betrag}: zweite Teilverrechnung im Februar`, { timeout: 60_000 }, async () => {
      const { id, korrektur } = await skonti(anzahl, betrag);
      await b.verrechnen(id, korrektur, 5_000, "2026-01-15");
      const januar = await monat("01");
      await b.verrechnen(id, korrektur, 5_700, "2026-02-15");
      expect.soft(await verprobung(), "nach der zweiten").toEqual([]);
      expect.soft((await monat("01")).ust19, "Januar 19 %").toBe(januar.ust19);
      expect.soft((await b.salden()).ust7).toBe(0);
    });
  }

  for (const rechtsform of ["einzelunternehmen", "gmbh"] as const)
    it(`Teilverrechnung aufheben und neu verrechnen (${rechtsform}): jeder Unterschied bleibt in seinem Monat`, { timeout: 60_000 }, async () => {
      const { id, korrektur } = await skonti(1, 2_380, rechtsform);
      const v = await b.verrechnen(id, korrektur, 5_000, "2026-01-15");
      const januar = await monat("01");
      const { reverseInvoiceSettlement } = await import("../rechnungen/verrechnung.ts");
      await reverseInvoiceSettlement(actor, v, "2026-02-15");
      expect.soft(await verprobung(), "nach dem Aufheben").toEqual([]);
      const februar = await monat("02");
      await b.verrechnen(id, korrektur, 10_700, "2026-03-15");
      expect.soft(await verprobung(), "nach der neuen Verrechnung").toEqual([]);
      expect.soft(await monat("01"), "Januar").toEqual(januar);
      expect.soft(await monat("02"), "Februar").toEqual(februar);
      // Skonto 23,80 € nur zu 19 %: 1.000,00 € − 20,00 € = 980,00 € × 19 % (§ 17 Abs. 1 UStG)
      expect.soft(await b.salden()).toMatchObject({ ust19: 18_620, ust7: 0 });
    });
});
