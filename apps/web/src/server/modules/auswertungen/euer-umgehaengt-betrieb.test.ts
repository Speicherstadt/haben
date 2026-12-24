import { ACCOUNTS } from "@haben/core";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, umgebung, type Zeile } from "./test-korrektur-ausbuchung.ts";
import { neuerSatz } from "./test-neuer-satz.ts";

/*
 * EÜR je Betrieb, wenn eine Korrektur Umsatz nur auf eine andere KOST1 umhängt: Rechnung über 1.000,00 € „PV“ und 100,00 € ohne KOST1
 * zu 19 %, dazu 100,00 € „PV“ zu 7 % (1.416,00 €). Die Korrektur gibt den 100,00 € die KOST1 „LEHRE“ und mindert die 7 % um 50,00 €
 * (−53,50 €). Ohne KOST1 zählt Umsatz beim Rückfall-Betrieb „PV“.
 */
describe.skipIf(!testDatabaseUrl)("EÜR je Betrieb, wenn eine Korrektur Umsatz umhängt (Postgres)", { timeout: 60_000 }, () => {
  const u = umgebung();
  const { beleg, verrechne, zahle, einnahmen } = neuerSatz(u);
  type Name = "PV" | "LEHRE";
  const betrieb = new Map<Name, string>();
  const kost1 = new Map<Name, string>();

  // Einmal für alle Tests: Die Umgebung leert Betriebe und Kostenstellen nicht, und ihr Leeren nähme das Bankkonto mit
  beforeAll(async () => {
    await leeren(u.sql)`truncate cost_centers, betriebe cascade`;
    for (const name of ["PV", "LEHRE"] as const) {
      const [b] = await u.sql<{ id: string }[]>`insert into betriebe (name, einkunftsart, is_fallback, created_by)
        values (${name}, ${name === "PV" ? "gewerbe" : "selbstaendig"}, ${name === "PV"}, 'test') returning id`;
      const [k] = await u.sql<{ id: string }[]>`insert into cost_centers (dimension, code, name, betrieb_id, created_by)
        values ('kost1', ${name}, ${name}, ${b!.id}, 'test') returning id`;
      betrieb.set(name, b!.id);
      kost1.set(name, k!.id);
    }
  });
  beforeEach(() => u.sql`update company set mehrere_betriebe = true`);

  const position = (netto: number, satz: Zeile["satz"], name?: Name): Zeile => ({ netto, satz, ...(name ? { kost1Id: kost1.get(name)! } : {}) });

  /** Rechnung und Korrektur; mit `leistungAb` steht die Umsatzsteuer zuerst auf „nicht fällig“ */
  async function umgehaengt(leistungAb: string | null) {
    const angaben = leistungAb ? { serviceFrom: leistungAb } : {};
    const id = await beleg([position(100_000, 1900, "PV"), position(10_000, 1900), position(10_000, 700, "PV")], "2026-09-01", undefined, angaben);
    const umhaengung = [position(-10_000, 1900), position(10_000, 1900, "LEHRE"), position(-5_000, 700, "PV")];
    return { id, korrektur: await beleg(umhaengung, "2026-09-10", id, angaben) };
  }
  type Belege = Awaited<ReturnType<typeof umgehaengt>>;

  /** Entgelt und Umsatzsteuer der Einnahmen 2026 je Betrieb */
  async function jeBetrieb() {
    const { euerJeBetrieb } = await import("./betriebe-euer.ts");
    const { je } = (await euerJeBetrieb(2026))!;
    const werte = (name: Name) => {
      const zeilen = je.get(betrieb.get(name)!)!.euer.einnahmen;
      const betrag = (key: string) => zeilen.find((z) => z.key === key)?.amount ?? 0;
      return { entgelt: betrag("einnahmenSteuerpflichtig"), steuer: betrag("vereinnahmteUst") };
    };
    return { PV: werte("PV"), LEHRE: werte("LEHRE") };
  }

  /** Umsatzsteuer im Journal mit der KOST1 „LEHRE“ */
  async function gebuchteSteuer() {
    const { ust, ustNichtFaellig } = ACCOUNTS[u.kr];
    const [zeile] = await u.sql<{ saldo: number }[]>`select coalesce(sum(credit - debit), 0)::int as saldo from journal_lines
      where kost1 = 'LEHRE' and account in ${u.sql([...Object.values(ust), ...Object.values(ustNichtFaellig)])}`;
    return zeile!.saldo;
  }

  const FAELLE = [
    { kontenrahmen: "SKR03", versteuerung: "ist", leistung: "ohne Leistungsdatum", ab: null },
    { kontenrahmen: "SKR04", versteuerung: "soll", leistung: "ohne Leistungsdatum", ab: null },
    { kontenrahmen: "SKR04", versteuerung: "ist", leistung: "mit Leistungsdatum", ab: "2026-09-01" },
    { kontenrahmen: "SKR03", versteuerung: "soll", leistung: "mit Leistungsdatum", ab: "2026-09-01" },
  ] as const;

  const ABLAEUFE: { ablauf: string; buche: (belege: Belege) => Promise<unknown> }[] = [
    {
      ablauf: "voll bezahlt, die Korrektur erstattet",
      buche: async ({ id, korrektur }) => {
        await zahle(id, 141_600, "2026-09-12");
        await zahle(korrektur, -5_350, "2026-10-05");
      },
    },
    {
      ablauf: "verrechnet, Rest bezahlt",
      buche: async ({ id, korrektur }) => {
        await verrechne(id, korrektur, 5_350);
        await zahle(id, 136_250, "2026-10-05");
      },
    },
    {
      ablauf: "Teilzahlung, verrechnet, Rest bezahlt",
      buche: async ({ id, korrektur }) => {
        await zahle(id, 50_000, "2026-09-12");
        await verrechne(id, korrektur, 5_350);
        await zahle(id, 86_250, "2026-10-05");
      },
    },
    {
      ablauf: "in zwei Teilen verrechnet, dazwischen und danach bezahlt",
      buche: async ({ id, korrektur }) => {
        await verrechne(id, korrektur, 2_000);
        await zahle(id, 60_000, "2026-09-20");
        await verrechne(id, korrektur, 3_350, "2026-09-25");
        await zahle(id, 76_250, "2026-10-05");
      },
    },
    {
      ablauf: "zum Teil verrechnet, zum Teil erstattet",
      buche: async ({ id, korrektur }) => {
        await verrechne(id, korrektur, 2_000);
        await zahle(id, 139_600, "2026-10-05");
        await zahle(korrektur, -3_350, "2026-10-06");
      },
    },
  ];

  it.each(FAELLE.flatMap((fall) => ABLAEUFE.map((ablauf) => ({ ...fall, ...ablauf }))))(
    "$kontenrahmen/$versteuerung $leistung: $ablauf",
    async ({ kontenrahmen, versteuerung, ab, buche }) => {
      await firma(u, { kontenrahmen, versteuerung });
      await buche(await umgehaengt(ab));
      expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 115_000, vereinnahmteUst: 21_250 });
      const steuer = await gebuchteSteuer();
      expect(await jeBetrieb()).toEqual({ PV: { entgelt: 105_000, steuer: 21_250 - steuer }, LEHRE: { entgelt: 10_000, steuer } });
    },
  );

  // Von 1.362,50 € kommen 1.352,50 € an: zu 19 % 1.091,93 € und 207,47 €, zu 7 % 49,63 € und 3,47 €
  it.each(FAELLE)("$kontenrahmen/$versteuerung $leistung: verrechnet, 10,00 € Skonto, Rest bezahlt", async ({ kontenrahmen, versteuerung, ab }) => {
    await firma(u, { kontenrahmen, versteuerung });
    const { id, korrektur } = await umgehaengt(ab);
    await verrechne(id, korrektur, 5_350);
    await u.bank.writeOff(actor, { kind: "skonto", invoiceId: id, amount: 1_000, date: "2026-10-05" });
    await zahle(id, 135_250, "2026-10-06");
    const { PV, LEHRE } = await jeBetrieb();
    expect([PV.entgelt, LEHRE.entgelt]).toEqual([104_229, 9_927]);
    expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 114_156, vereinnahmteUst: 21_094 });
    expect(PV.steuer + LEHRE.steuer).toBe(21_094);
  });

  it.each(FAELLE)("$kontenrahmen/$versteuerung $leistung: Verrechnung aufgehoben und nachgezahlt", async ({ kontenrahmen, versteuerung, ab }) => {
    await firma(u, { kontenrahmen, versteuerung });
    const { id, korrektur } = await umgehaengt(ab);
    const verrechnung = await verrechne(id, korrektur, 5_350);
    await zahle(id, 136_250, "2026-10-05");
    await u.invoices.reverseInvoiceSettlement(actor, verrechnung, "2026-10-10", "doch erstattet");
    await zahle(id, 5_350, "2026-10-11");
    const { PV, LEHRE } = await jeBetrieb();
    expect([PV.entgelt, LEHRE.entgelt]).toEqual([120_000, 0]);
  });
});
