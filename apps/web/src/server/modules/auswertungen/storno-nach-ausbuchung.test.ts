import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, umgebung, type Zeile } from "./test-korrektur-ausbuchung.ts";
import { neuerSatz, NICHTS } from "./test-neuer-satz.ts";

/*
 * Storno einer Rechnung, die eine Korrektur und ein wieder aufgehobenes Skonto hatte (#4136): Die Zahlung nach dem Skonto trägt
 * andere Anteile je Satz als die Rechnung, weil das Skonto nur die Entgelte nach der Korrektur mindert. Die Rückzahlung nimmt
 * zurück, was die Zahlungen gemeldet haben (§ 17 Abs. 2 Nr. 3 UStG), am Ende bleibt nichts.
 */

const ZWEI_SAETZE: Zeile[] = [
  { netto: 100_000, satz: 1900 },
  { netto: 10_000, satz: 700 },
];
/** Rechnung, vorher Bezahltes, Korrektur zu 7 % und Skonto */
const FAELLE = [
  { name: "ganz zurückgenommener Satz", zeilen: ZWEI_SAETZE, bezahlt: 0, korrektur: 10_000, skonto: 2_380 },
  {
    name: "Teilzahlung und großer Abzug",
    zeilen: [
      { netto: 100_000, satz: 1900 },
      { netto: 100_000, satz: 700 },
    ] satisfies Zeile[],
    bezahlt: 100_000,
    korrektur: 90_000,
    skonto: 20_000,
  },
];
const STAENDE = ["offen", "verrechnet", "erstattet"] as const;
/** Mit Leistungsdatum bucht der Anzahlungsplan die Umsatzsteuer */
const LEISTUNG = { serviceFrom: "2026-08-01", serviceTo: "2026-08-31" };

describe.skipIf(!testDatabaseUrl)("Storno nach Korrektur und Skonto (Postgres, #4136)", () => {
  const u = umgebung();
  const { beleg, zahle, verrechne, kennzahlen, einnahmen, nichtFaellig, genannt } = neuerSatz(u);

  async function gemeldet() {
    const summe = { ...NICHTS };
    for (const monat of [8, 9, 10, 11]) {
      const zahlen = await kennzahlen(monat);
      for (const kz of ["kz81", "tax81", "kz86", "tax86"] as const) summe[kz] += zahlen[kz];
    }
    return summe;
  }

  /** Storniert Rechnung und Korrektur und zahlt zurück, was auf sie bezahlt ist, in zwei Raten */
  async function stornieren(id: string) {
    await u.invoices.cancelInvoice(actor, id, "2026-11-02");
    const stornos = await u.sql<{ id: string; bezahlt: number }[]>`
      select s.id, sum(a.amount)::int as bezahlt from invoices s join allocations a on a.invoice_id = s.corrects_id where s.kind = 'storno' group by s.id`;
    for (const s of stornos) {
      const erste = Math.trunc(s.bezahlt / 3);
      await zahle(s.id, -erste, "2026-11-10");
      await zahle(s.id, erste - s.bezahlt, "2026-11-11");
    }
  }

  it.each(
    FAELLE.flatMap((fall) =>
      STAENDE.flatMap((stand) =>
        [
          { kontenrahmen: "SKR03", versteuerung: "ist", leistungsdatum: "ohne Leistungsdatum", angaben: undefined } as const,
          { kontenrahmen: "SKR04", versteuerung: "ist", leistungsdatum: "mit Leistungsdatum", angaben: LEISTUNG } as const,
          { kontenrahmen: "SKR03", versteuerung: "soll", leistungsdatum: "ohne Leistungsdatum", angaben: undefined } as const,
          { kontenrahmen: "SKR04", versteuerung: "soll", leistungsdatum: "mit Leistungsdatum", angaben: LEISTUNG } as const,
        ].map((art) => ({ ...fall, stand, ...art })),
      ),
    ),
  )(
    "$kontenrahmen/$versteuerung, $leistungsdatum, Korrektur $stand, $name: Nach Aufheben, Storno und Rückzahlung bleibt nichts",
    async ({ kontenrahmen, versteuerung, angaben, stand, zeilen, bezahlt, korrektur, skonto }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const id = await beleg(zeilen, "2026-09-01", undefined, angaben);
      if (bezahlt) await zahle(id, bezahlt, "2026-09-05");
      const korrekturId = await beleg([{ netto: -korrektur, satz: 700 }], "2026-09-10", id, angaben);
      const gemindert = korrektur * 1.07;
      if (stand === "erstattet") await zahle(korrekturId, -gemindert, "2026-09-20");
      const verrechnung = stand === "verrechnet" ? await verrechne(id, korrekturId, gemindert, "2026-09-20") : undefined;
      await u.bank.writeOff(actor, { kind: "skonto", invoiceId: id, date: "2026-10-05", amount: skonto });
      const brutto = zeilen.reduce((summe, z) => summe + z.netto * (1 + z.satz / 10_000), 0);
      await zahle(id, Math.round(brutto) - bezahlt - skonto - (verrechnung ? gemindert : 0), "2026-10-08");

      const [ausbuchung] = await u.bank.listWriteOffs({ invoiceId: id });
      await u.bank.reverseWriteOff(actor, ausbuchung!.id, "2026-10-20");
      if (verrechnung) await u.invoices.reverseInvoiceSettlement(actor, verrechnung, "2026-10-21");
      await stornieren(id);
      expect(await gemeldet()).toEqual(NICHTS);
      expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
      expect(await einnahmen()).toEqual({});
      expect(await genannt()).toEqual([]);
    },
    60_000,
  );

  // Vor #4136 verteilte sich die Rückzahlung wie das Storno, also 1.273,20 € bzw. 600,00 € über die ganze Rechnung. Umgestellt ist
  // nur ihr gespeicherter Anteil, den die EÜR liest; die Voranmeldung liest das Journal
  it.each([
    {
      name: "ganz zurückgezahlt, bleibt wie gebucht",
      frueher: 127_320,
      anteil: [
        { rate: 1900, base: -98_165, tax: -18_652 },
        { rate: 700, base: -9_816, tax: -687 },
      ],
      einnahmenDanach: { einnahmenSteuerpflichtig: 19, vereinnahmteUst: -19 },
    },
    {
      name: "erste Rate, die letzte gleicht aus",
      frueher: 60_000,
      anteil: [
        { rate: 1900, base: -46_261, tax: -8_789 },
        { rate: 700, base: -4_626, tax: -324 },
      ],
      einnahmenDanach: {},
    },
  ])(
    "Ist: Rückzahlung von früher, über das Storno verteilt, in der EÜR: $name",
    async ({ frueher, anteil, einnahmenDanach }) => {
      await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
      const id = await beleg(ZWEI_SAETZE, "2026-09-01");
      await zahle(await beleg([{ netto: -10_000, satz: 700 }], "2026-09-10", id), -10_700, "2026-09-20");
      await u.bank.writeOff(actor, { kind: "skonto", invoiceId: id, date: "2026-10-05", amount: 2_380 });
      await zahle(id, 127_320, "2026-10-08");
      const [ausbuchung] = await u.bank.listWriteOffs({ invoiceId: id });
      await u.bank.reverseWriteOff(actor, ausbuchung!.id, "2026-10-20");
      await u.invoices.cancelInvoice(actor, id, "2026-11-02");
      const [storno, zurKorrektur] = await u.sql<{ id: string }[]>`select id from invoices where kind = 'storno' order by corrects_id = ${id} desc`;
      await zahle(zurKorrektur!.id, 10_700, "2026-11-09");
      await zahle(storno!.id, -frueher, "2026-11-10");
      await u.sql.begin(async (tx) => {
        await tx`alter table allocations disable trigger user`;
        await tx`update allocations set tax_shares = ${JSON.stringify(anteil)}::text::jsonb where invoice_id = ${storno!.id}`;
        await tx`alter table allocations enable trigger user`;
      });
      if (frueher < 127_320) await zahle(storno!.id, frueher - 127_320, "2026-11-11");
      expect(await einnahmen()).toEqual(einnahmenDanach);
    },
    60_000,
  );
});
