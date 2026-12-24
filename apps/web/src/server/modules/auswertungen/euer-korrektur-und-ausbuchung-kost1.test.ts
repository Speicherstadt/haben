import { beforeAll, describe, expect, it } from "vitest";
import { leeren, testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, umgebung, type Zeile } from "./test-korrektur-ausbuchung.ts";
import { neuerSatz } from "./test-neuer-satz.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";

/*
 * Skonto oder Forderungsausfall neben einer Korrektur (#3907), je KOST1: Die Kostenstellen teilen genau die Einnahmen der EÜR auf,
 * auch die Berichtigung am Tag der Verrechnung.
 */
describe.skipIf(!testDatabaseUrl)("EÜR nach Korrektur und Ausbuchung, je KOST1 (Postgres, #3907)", () => {
  const u = umgebung();
  const { verrechne, zahle, einnahmen } = neuerSatz(u);
  type Position = Zeile & { kost1?: "A" | "B" | "C" };
  const kost1Id = new Map<string, string>();

  // Einmal für alle Tests: Die Umgebung leert die Kostenstellen nicht, und ihr Leeren nähme das Bankkonto mit
  beforeAll(async () => {
    await leeren(u.sql)`truncate cost_centers cascade`;
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    for (const code of ["A", "B", "C"]) kost1Id.set(code, await createCostCenter(actor, { dimension: "kost1", code, name: code }));
  });

  async function beleg(positionen: Position[], issueDate: string, correctsId?: string) {
    const lines = positionen.map((p) => ({
      description: "Leistung",
      quantity: 1000,
      unit: "Psch." as const,
      unitPrice: p.netto,
      taxRate: p.satz,
      kost1Id: p.kost1 ? kost1Id.get(p.kost1)! : null,
    }));
    const kopf = { contactId: u.contactId, issueDate, serviceFrom: null, serviceTo: null, paymentTermDays: 14, format: "zugferd" as const, note: "" };
    const draft = await u.invoices.createDraft(actor, { ...kopf, lines }, correctsId ? { kind: "korrektur", correctsId } : {});
    return (await u.invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand)).id;
  }

  /** Einnahmen der EÜR 2026 je KOST1 brutto, ohne Beträge von null */
  async function jeKost1() {
    const { gruppen } = await u.reports.kostenstellenBericht({ von: "2026-01-01", bis: "2026-12-31", seite: 1, modus: "euer" });
    return Object.fromEntries(gruppen.filter((g) => g.ertrag !== 0).map((g) => [g.code ?? "ohne", g.ertrag]));
  }

  const POSITIONEN: Record<string, Position[]> = {
    "je Satz eine Kostenstelle": [
      { netto: 100_000, satz: 1900, kost1: "A" },
      { netto: 10_000, satz: 700, kost1: "B" },
    ],
    "19 % auf zwei Kostenstellen": [
      { netto: 60_000, satz: 1900, kost1: "A" },
      { netto: 40_000, satz: 1900, kost1: "C" },
      { netto: 10_000, satz: 700, kost1: "B" },
    ],
  };
  const ZU_7: Position[] = [{ netto: -10_000, satz: 700, kost1: "B" }];

  async function skontoVorVerrechnung(positionen: Position[]) {
    const id = await beleg(positionen, "2026-09-01");
    const korrektur = await beleg(ZU_7, "2026-09-10", id);
    await u.bank.writeOff(actor, { kind: "skonto", invoiceId: id, amount: 3_570, date: "2026-09-12" });
    await verrechne(id, korrektur, 10_700);
    await zahle(id, 115_430, "2026-10-06");
  }

  async function verrechnetNachAusfall(positionen: Position[]) {
    const id = await beleg(positionen, "2026-09-01");
    await zahle(id, 59_500, "2026-09-05");
    const korrektur = await beleg(ZU_7, "2026-09-10", id);
    await u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: id, amount: 59_500, date: "2026-10-05" });
    await verrechne(id, korrektur, 10_700, "2026-11-02");
  }

  it.each(
    (["SKR03", "SKR04"] as const).flatMap((kontenrahmen) =>
      Object.keys(POSITIONEN).flatMap((name) => [
        // 1.154,30 €, alles zu 19 %
        { kontenrahmen, name, fall: "Skonto, verrechnet, Rest bezahlt", ablauf: skontoVorVerrechnung, versteuerung: "soll" as const, brutto: 115_430, zu7: 0 },
        { kontenrahmen, name, fall: "Skonto, verrechnet, Rest bezahlt", ablauf: skontoVorVerrechnung, versteuerung: "ist" as const, brutto: 115_430, zu7: 0 },
        { kontenrahmen, name, fall: "Rest fällt aus, dann verrechnet", ablauf: verrechnetNachAusfall, versteuerung: "soll" as const, brutto: 59_500, zu7: 0 },
        // Bei Ist zählt die Teilzahlung wie gemeldet: 45,88 € und 3,21 € zu 7 %
        {
          kontenrahmen,
          name,
          fall: "Rest fällt aus, dann verrechnet",
          ablauf: verrechnetNachAusfall,
          versteuerung: "ist" as const,
          brutto: 59_500,
          zu7: 4_909,
        },
      ]),
    ),
  )("$kontenrahmen/$versteuerung, $name: $fall", async ({ kontenrahmen, name, ablauf, versteuerung, brutto, zu7 }) => {
    await firma(u, { kontenrahmen, versteuerung });
    await ablauf(POSITIONEN[name]!);
    const zu19 = brutto - zu7;
    const a = name === "je Satz eine Kostenstelle" ? zu19 : Math.round(zu19 * 0.6);
    const erwartet = { A: a, ...(zu19 - a ? { C: zu19 - a } : {}), ...(zu7 ? { B: zu7 } : {}) };
    expect(Object.values(await einnahmen()).reduce((summe, betrag) => summe + betrag, 0)).toBe(brutto);
    expect(await jeKost1()).toEqual(erwartet);
  });
});
