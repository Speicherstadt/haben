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

  /** Rechnung und Korrektur; mit Leistungsdatum steht die Umsatzsteuer zuerst auf „nicht fällig“ */
  async function umgehaengt(mitLeistung: boolean, { jahr = 2026, neu = 10_000, gemindert = 5_000 } = {}) {
    const angaben = mitLeistung ? { serviceFrom: `${jahr}-09-01` } : {};
    const rechnung = [position(100_000, 1900, "PV"), position(10_000, 1900), position(10_000, 700, "PV")];
    const id = await beleg(rechnung, `${jahr}-09-01`, undefined, angaben);
    const umhaengung = [position(-10_000, 1900), position(neu, 1900, "LEHRE"), position(-gemindert, 700, "PV")];
    return { id, korrektur: await beleg(umhaengung, `${jahr}-09-10`, id, angaben) };
  }
  type Belege = Awaited<ReturnType<typeof umgehaengt>>;

  /** Entgelt und Umsatzsteuer der Einnahmen je Betrieb */
  async function jeBetrieb(jahr = 2026) {
    const { euerJeBetrieb } = await import("./betriebe-euer.ts");
    const { je } = (await euerJeBetrieb(jahr))!;
    const werte = (name: Name) => {
      const zeilen = je.get(betrieb.get(name)!)!.euer.einnahmen;
      const betrag = (key: string) => zeilen.find((z) => z.key === key)?.amount ?? 0;
      return { entgelt: betrag("einnahmenSteuerpflichtig"), steuer: betrag("vereinnahmteUst") };
    };
    return { PV: werte("PV"), LEHRE: werte("LEHRE") };
  }
  const entgelt = async (jahr?: number) => {
    const { PV, LEHRE } = await jeBetrieb(jahr);
    return { PV: PV.entgelt, LEHRE: LEHRE.entgelt };
  };
  const hebeAuf = (verrechnung: string, date: string) => u.invoices.reverseInvoiceSettlement(actor, verrechnung, date, "doch erstattet");
  const bucheAus = (id: string, kind: "skonto" | "forderungsausfall", amount: number, date: string) =>
    u.bank.writeOff(actor, { kind, invoiceId: id, amount, date });

  /** Umsatzsteuer im Journal mit der KOST1 „LEHRE“ */
  async function gebuchteSteuer() {
    const { ust, ustNichtFaellig } = ACCOUNTS[u.kr];
    const [zeile] = await u.sql<{ saldo: number }[]>`select coalesce(sum(credit - debit), 0)::int as saldo from journal_lines
      where kost1 = 'LEHRE' and account in ${u.sql([...Object.values(ust), ...Object.values(ustNichtFaellig)])}`;
    return zeile!.saldo;
  }

  const FAELLE = [
    { kontenrahmen: "SKR03", versteuerung: "ist", leistung: "ohne Leistungsdatum", mitLeistung: false },
    { kontenrahmen: "SKR04", versteuerung: "soll", leistung: "ohne Leistungsdatum", mitLeistung: false },
    { kontenrahmen: "SKR04", versteuerung: "ist", leistung: "mit Leistungsdatum", mitLeistung: true },
    { kontenrahmen: "SKR03", versteuerung: "soll", leistung: "mit Leistungsdatum", mitLeistung: true },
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
  const [SKR03_IST, SKR04_SOLL] = FAELLE;

  it.each(FAELLE.flatMap((fall) => ABLAEUFE.map((ablauf) => ({ ...fall, ...ablauf }))))(
    "$kontenrahmen/$versteuerung $leistung: $ablauf",
    async ({ kontenrahmen, versteuerung, mitLeistung, buche }) => {
      await firma(u, { kontenrahmen, versteuerung });
      await buche(await umgehaengt(mitLeistung));
      expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 115_000, vereinnahmteUst: 21_250 });
      const steuer = await gebuchteSteuer();
      expect(await jeBetrieb()).toEqual({ PV: { entgelt: 105_000, steuer: 21_250 - steuer }, LEHRE: { entgelt: 10_000, steuer } });
    },
  );

  // Von 1.362,50 € kommen 1.352,50 € an: zu 19 % 1.091,93 € und 207,47 €, zu 7 % 49,63 € und 3,47 €; „LEHRE“ 100,00 € · 1.352,50 / 1.362,50
  it.each(FAELLE)("$kontenrahmen/$versteuerung $leistung: verrechnet, 10,00 € Skonto, Rest bezahlt", async ({ kontenrahmen, versteuerung, mitLeistung }) => {
    await firma(u, { kontenrahmen, versteuerung });
    const { id, korrektur } = await umgehaengt(mitLeistung);
    await verrechne(id, korrektur, 5_350);
    await bucheAus(id, "skonto", 1_000, "2026-10-05");
    await zahle(id, 135_250, "2026-10-06");
    expect(await entgelt()).toEqual({ PV: 104_229, LEHRE: 9_927 });
    expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 114_156, vereinnahmteUst: 21_094 });
    const { PV, LEHRE } = await jeBetrieb();
    expect(PV.steuer + LEHRE.steuer).toBe(21_094);
  });

  // Der Umsatz zieht am Tag der Verrechnung um, auch ins neue Jahr. Die Zahlung davor verteilt sich noch auf die ganze Rechnung:
  // von 1.362,50 € zu 19 % 1.058,44 €, zu 7 % 96,22 €
  it.each(FAELLE)("$kontenrahmen/$versteuerung $leistung: 2025 bezahlt, 2026 verrechnet", async ({ kontenrahmen, versteuerung, mitLeistung }) => {
    await firma(u, { kontenrahmen, versteuerung });
    const { id, korrektur } = await umgehaengt(mitLeistung, { jahr: 2025 });
    await zahle(id, 136_250, "2025-12-12");
    await verrechne(id, korrektur, 5_350, "2026-01-10");
    expect(await entgelt(2025)).toEqual({ PV: 115_466, LEHRE: 0 });
    expect(await entgelt(2026)).toEqual({ PV: -10_000, LEHRE: 10_000 });
    expect(await einnahmen()).toEqual({});
  });

  // Ohne Zufluss keine Einnahme (§ 11 Abs. 1 Satz 1 EStG), auch wenn eine Buchung vor eine frühere datiert ist
  it.each(FAELLE)(
    "$kontenrahmen/$versteuerung $leistung: 2025 bezahlt, 2026 verrechnet, die Zuordnung zum Tag der Zahlung aufgehoben",
    async ({ kontenrahmen, versteuerung, mitLeistung }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const { id, korrektur } = await umgehaengt(mitLeistung, { jahr: 2025 });
      const umsatz = await zahle(id, 136_250, "2025-12-12");
      await verrechne(id, korrektur, 5_350, "2026-01-10");
      const [zuordnung] = await u.sql<{ id: string }[]>`select id from allocations where transaction_id = ${umsatz} and reverses_id is null`;
      await u.bank.reverseAllocation(actor, zuordnung!.id, "2025-12-12");
      expect(await entgelt(2025)).toEqual({ PV: 0, LEHRE: 0 });
      expect(await entgelt(2026)).toEqual({ PV: 0, LEHRE: 0 });
    },
  );

  it.each(FAELLE)(
    "$kontenrahmen/$versteuerung $leistung: 2026 bezahlt, danach zum Dezember 2025 verrechnet",
    async ({ kontenrahmen, versteuerung, mitLeistung }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const { id, korrektur } = await umgehaengt(mitLeistung, { jahr: 2025 });
      await zahle(id, 136_250, "2026-01-05");
      await verrechne(id, korrektur, 5_350, "2025-12-20");
      expect(await entgelt(2025)).toEqual({ PV: 0, LEHRE: 0 });
      expect(await entgelt(2026)).toEqual({ PV: 105_466, LEHRE: 10_000 });
    },
  );

  // Nach Datum gibt es 2025 beides: die ganze Zahlung von 1.416,00 € und die Verrechnung. „LEHRE“ bekommt trotzdem nur 100,00 €
  it.each([SKR03_IST, SKR04_SOLL])(
    "$kontenrahmen/$versteuerung: Zahlung 2026 aufgehoben, danach zum Dezember 2025 verrechnet",
    async ({ kontenrahmen, versteuerung, mitLeistung }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const { id, korrektur } = await umgehaengt(mitLeistung, { jahr: 2025 });
      const umsatz = await zahle(id, 141_600, "2025-12-12");
      const [zuordnung] = await u.sql<{ id: string }[]>`select id from allocations where transaction_id = ${umsatz} and reverses_id is null`;
      await u.bank.reverseAllocation(actor, zuordnung!.id, "2026-01-10");
      await verrechne(id, korrektur, 5_350, "2025-12-20");
      expect(await entgelt(2025)).toEqual({ PV: 110_000, LEHRE: 10_000 });
      expect(await entgelt(2026)).toEqual({ PV: -110_000, LEHRE: -10_000 });
    },
  );

  it.each(FAELLE)("$kontenrahmen/$versteuerung $leistung: zwei Korrekturen hängen je einen Teil um", async ({ kontenrahmen, versteuerung, mitLeistung }) => {
    await firma(u, { kontenrahmen, versteuerung });
    const angaben = mitLeistung ? { serviceFrom: "2026-09-01" } : {};
    const id = await beleg([position(100_000, 1900, "PV"), position(10_000, 1900), position(10_000, 700, "PV")], "2026-09-01", undefined, angaben);
    const korrektur = (netto: number, gemindert: number) =>
      beleg([position(-netto, 1900), position(netto, 1900, "LEHRE"), position(-gemindert, 700, "PV")], "2026-09-10", id, angaben);
    await verrechne(id, await korrektur(6_000, 5_000), 5_350);
    await verrechne(id, await korrektur(4_000, 1_000), 1_070);
    await zahle(id, 135_180, "2026-10-05");
    expect(await entgelt()).toEqual({ PV: 104_000, LEHRE: 10_000 });
  });

  // Rechnung 1.404,00 €, nach der Korrektur 1.344,50 €; davon kommen 1.334,50 € an: „LEHRE“ 100,00 € · 1.334,50 / 1.344,50
  it.each(FAELLE)(
    "$kontenrahmen/$versteuerung $leistung: Umhängung zu 7 %, verrechnet, 10,00 € Skonto, Rest bezahlt",
    async ({ kontenrahmen, versteuerung, mitLeistung }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const angaben = mitLeistung ? { serviceFrom: "2026-09-01" } : {};
      const id = await beleg([position(100_000, 1900, "PV"), position(10_000, 700), position(10_000, 700, "PV")], "2026-09-01", undefined, angaben);
      const korrektur = await beleg([position(-10_000, 700), position(10_000, 700, "LEHRE"), position(-5_000, 1900, "PV")], "2026-09-10", id, angaben);
      await verrechne(id, korrektur, 5_950);
      await bucheAus(id, "skonto", 1_000, "2026-10-05");
      await zahle(id, 133_450, "2026-10-06");
      expect((await entgelt()).LEHRE).toBe(9_926);
    },
  );

  // Bei Soll berichtigt die Verrechnung auch Entgelt und Umsatzsteuer (#3907), bei Ist nicht
  it.each([
    { ...SKR03_IST, gesamt: 114_622 },
    { ...SKR04_SOLL, gesamt: 114_156 },
  ])("$kontenrahmen/$versteuerung: 10,00 € Skonto, bezahlt, dann verrechnet", async ({ kontenrahmen, versteuerung, mitLeistung, gesamt }) => {
    await firma(u, { kontenrahmen, versteuerung });
    const { id, korrektur } = await umgehaengt(mitLeistung);
    await bucheAus(id, "skonto", 1_000, "2026-09-12");
    await zahle(id, 135_250, "2026-09-12");
    await verrechne(id, korrektur, 5_350);
    expect(await entgelt()).toEqual({ PV: gesamt - 9_927, LEHRE: 9_927 });
  });

  // 0,01 € weniger bei „LEHRE“: Die 19 % ergeben nur fast null, gerundet auf die Hälfte wäre es alles oder nichts
  it.each([SKR03_IST, SKR04_SOLL])(
    "$kontenrahmen/$versteuerung: fast gleicher Betrag, in zwei Hälften verrechnet",
    async ({ kontenrahmen, versteuerung, mitLeistung }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const { id, korrektur } = await umgehaengt(mitLeistung, { neu: 9_999, gemindert: 5_001 });
      await verrechne(id, korrektur, 2_676);
      await verrechne(id, korrektur, 2_676);
      await zahle(id, 136_248, "2026-10-05");
      expect(await entgelt()).toEqual({ PV: 104_999, LEHRE: 9_999 });
    },
  );

  // Erstattung und Verrechnung hängen zusammen genau die 99,99 € um, in jeder Reihenfolge. Die 0,01 € Minderung rundet jede für
  // sich, deshalb hat die ganze Firma 1.149,99 € Entgelt statt 1.149,98 €
  it.each(FAELLE.flatMap((fall) => [true, false].map((erstErstattet) => ({ ...fall, erstErstattet }))))(
    "$kontenrahmen/$versteuerung $leistung: fast gleicher Betrag, ein Viertel erstattet und der Rest verrechnet, erst erstattet: $erstErstattet",
    async ({ kontenrahmen, versteuerung, mitLeistung, erstErstattet }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const { id, korrektur } = await umgehaengt(mitLeistung, { neu: 9_999, gemindert: 5_001 });
      if (erstErstattet) await zahle(korrektur, -1_338, "2026-09-08");
      await verrechne(id, korrektur, 4_014);
      if (!erstErstattet) await zahle(korrektur, -1_338, "2026-09-18");
      await zahle(id, 137_586, "2026-10-05");
      expect(await entgelt()).toEqual({ PV: 105_000, LEHRE: 9_999 });
    },
  );

  it.each(FAELLE)("$kontenrahmen/$versteuerung $leistung: Verrechnung aufgehoben und nachgezahlt", async ({ kontenrahmen, versteuerung, mitLeistung }) => {
    await firma(u, { kontenrahmen, versteuerung });
    const { id, korrektur } = await umgehaengt(mitLeistung);
    const verrechnung = await verrechne(id, korrektur, 5_350);
    await zahle(id, 136_250, "2026-10-05");
    await hebeAuf(verrechnung, "2026-10-10");
    await zahle(id, 5_350, "2026-10-11");
    expect(await entgelt()).toEqual({ PV: 120_000, LEHRE: 0 });
  });

  // Zugeflossen sind 1.309,00 €; „LEHRE“ hat über beide Belege nur 100,00 € Umsatz
  it.each(FAELLE)(
    "$kontenrahmen/$versteuerung $leistung: 2025 aufgehoben und erstattet, 2026 nachgezahlt",
    async ({ kontenrahmen, versteuerung, mitLeistung }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const { id, korrektur } = await umgehaengt(mitLeistung, { jahr: 2025 });
      const verrechnung = await verrechne(id, korrektur, 5_350, "2025-09-15");
      await zahle(id, 136_250, "2025-10-05");
      await hebeAuf(verrechnung, "2025-12-10");
      await zahle(korrektur, -5_350, "2025-12-12");
      await zahle(id, 5_350, "2026-01-10");
      expect(await entgelt(2025)).toEqual({ PV: 100_000, LEHRE: 10_000 });
      expect(await entgelt(2026)).toEqual({ PV: 5_000, LEHRE: 0 });
    },
  );

  // Bei Soll zählt die EÜR wie die Voranmeldung: Von den 53,50 € sind nach der ganzen Rechnung 45,34 € Entgelt
  it.each([
    { ...SKR03_IST, gesamt: 110_000 },
    { ...SKR04_SOLL, gesamt: 110_466 },
  ])("$kontenrahmen/$versteuerung: aufgehoben und erstattet, der Rest fällt aus", async ({ kontenrahmen, versteuerung, mitLeistung, gesamt }) => {
    await firma(u, { kontenrahmen, versteuerung });
    const { id, korrektur } = await umgehaengt(mitLeistung);
    const verrechnung = await verrechne(id, korrektur, 5_350);
    await zahle(id, 136_250, "2026-10-05");
    await hebeAuf(verrechnung, "2026-10-10");
    await zahle(korrektur, -5_350, "2026-10-12");
    await bucheAus(id, "forderungsausfall", 5_350, "2026-10-20");
    expect(await entgelt()).toEqual({ PV: gesamt - 10_000, LEHRE: 10_000 });
  });

  it.each(FAELLE)("$kontenrahmen/$versteuerung $leistung: nie bezahlt, keine Einnahme je Betrieb", async ({ kontenrahmen, versteuerung, mitLeistung }) => {
    await firma(u, { kontenrahmen, versteuerung });
    const { id, korrektur } = await umgehaengt(mitLeistung);
    await bucheAus(id, "forderungsausfall", 60_000, "2026-09-12");
    await verrechne(id, korrektur, 5_350);
    await bucheAus(id, "forderungsausfall", 76_250, "2026-10-08");
    expect(await einnahmen()).toEqual({});
    expect(await jeBetrieb()).toEqual({ PV: { entgelt: 0, steuer: 0 }, LEHRE: { entgelt: 0, steuer: 0 } });
  });

  // Das Storno der Korrektur fordert zurück, was von ihr schon erstattet oder verrechnet war
  it.each(FAELLE)(
    "$kontenrahmen/$versteuerung $leistung: Korrektur zum Teil erstattet, dann alles storniert",
    async ({ kontenrahmen, versteuerung, mitLeistung }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const { id, korrektur } = await umgehaengt(mitLeistung);
      const verrechnung = await verrechne(id, korrektur, 3_350);
      await zahle(id, 138_250, "2026-10-05");
      await zahle(korrektur, -2_000, "2026-10-06");
      await hebeAuf(verrechnung, "2026-10-10");
      const storno = await u.invoices.cancelInvoice(actor, id, "2026-10-12");
      const [zurueck] = await u.sql<{ id: string }[]>`select id from invoices where corrects_id = ${korrektur} and kind = 'storno'`;
      await zahle(storno.id, -138_250, "2026-10-20");
      await zahle(zurueck!.id, 2_000, "2026-10-21");
      expect(await einnahmen()).toEqual({});
      expect(await jeBetrieb()).toEqual({ PV: { entgelt: 0, steuer: 0 }, LEHRE: { entgelt: 0, steuer: 0 } });
    },
  );

  // Zahlung und Rückzahlung verteilen sich gleich, auch wenn sich die Beträge eines Satzes nur fast aufheben
  it.each([SKR03_IST, SKR04_SOLL])(
    "$kontenrahmen/$versteuerung: Korrektur mit fast gleichen Beträgen zu einem Viertel erstattet, dann alles storniert",
    async ({ kontenrahmen, versteuerung, mitLeistung }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const { id, korrektur } = await umgehaengt(mitLeistung, { neu: 9_999, gemindert: 5_001 });
      await zahle(id, 141_600, "2026-09-12");
      await zahle(korrektur, -1_338, "2026-09-14");
      const storno = await u.invoices.cancelInvoice(actor, id, "2026-10-12");
      const [zurueck] = await u.sql<{ id: string }[]>`select id from invoices where corrects_id = ${korrektur} and kind = 'storno'`;
      await zahle(storno.id, -141_600, "2026-10-20");
      await zahle(zurueck!.id, 1_338, "2026-10-21");
      expect(await entgelt()).toEqual({ PV: 0, LEHRE: 0 });
    },
  );

  // Genau gerechnet wären es je 0,01 € mehr bei „LEHRE“; Zahlen vergangener Jahre sollen sich dafür nicht verschieben
  it("Rechnung mit Abzug angezahlt: verteilt sich wie bisher", async () => {
    await firma(u, SKR03_IST);
    const id = await beleg([position(100_000, 1900, "LEHRE"), position(-90_000, 1900), position(50_000, 700, "PV")], "2026-09-01");
    await zahle(id, 20_000, "2026-09-12");
    expect(await entgelt()).toEqual({ PV: -12_231, LEHRE: 30_580 });
  });

  // Nach dem gerundeten Anteil (0,17 € von 0,50 €) wären es 33,83 €
  it("Korrektur mit 0,50 € Unterschied zu einem Drittel erstattet: ein Drittel zieht um", async () => {
    await firma(u, SKR03_IST);
    const { korrektur } = await umgehaengt(false, { neu: 9_950 });
    await zahle(korrektur, -1_803, "2026-09-14");
    expect((await entgelt()).LEHRE).toBe(3_317);
  });

  it("Korrektur, die mehr mindert als umhängt, zum Teil erstattet: verteilt sich wie bisher", async () => {
    await firma(u, SKR03_IST);
    const { id } = await umgehaengt(false);
    const korrektur = await beleg([position(-10_000, 1900), position(4_000, 1900, "LEHRE")], "2026-09-11", id);
    await zahle(korrektur, -574, "2026-09-12");
    expect(await entgelt()).toEqual({ PV: -803, LEHRE: 321 });
  });

  it.each([SKR03_IST, SKR04_SOLL])(
    "$kontenrahmen/$versteuerung: Rechnung mit Abzug ohne Korrektur, angezahlt, storniert, erstattet",
    async ({ kontenrahmen, versteuerung }) => {
      await firma(u, { kontenrahmen, versteuerung });
      const id = await beleg([position(100_000, 1900, "LEHRE"), position(-99_999, 1900), position(50_000, 700, "PV")], "2026-09-01");
      await zahle(id, 20_000, "2026-09-12");
      const storno = await u.invoices.cancelInvoice(actor, id, "2026-10-12");
      await zahle(storno.id, -20_000, "2026-10-20");
      expect(await jeBetrieb()).toEqual({ PV: { entgelt: 0, steuer: 0 }, LEHRE: { entgelt: 0, steuer: 0 } });
    },
  );

  it.each(FAELLE)("$kontenrahmen/$versteuerung $leistung: aufgehoben, storniert und erstattet", async ({ kontenrahmen, versteuerung, mitLeistung }) => {
    await firma(u, { kontenrahmen, versteuerung });
    const { id, korrektur } = await umgehaengt(mitLeistung);
    const verrechnung = await verrechne(id, korrektur, 5_350);
    await zahle(id, 136_250, "2026-10-05");
    await hebeAuf(verrechnung, "2026-10-10");
    const storno = await u.invoices.cancelInvoice(actor, id, "2026-10-12");
    await zahle(storno.id, -136_250, "2026-10-20");
    expect(await einnahmen()).toEqual({});
    expect(await jeBetrieb()).toEqual({ PV: { entgelt: 0, steuer: 0 }, LEHRE: { entgelt: 0, steuer: 0 } });
  });
});
