import { describe, expect, it, vi } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, firma, umgebung } from "./test-korrektur-ausbuchung.ts";
import { BERICHTIGT, neuerSatz, NICHTS } from "./test-neuer-satz.ts";

/*
 * Zahlungen und Ausbuchungen, die vor #3862 gebucht wurden: ohne den Satz, den erst die verrechnete Korrektur einführt. Sie
 * ändern sich nicht von selbst, weder in der Voranmeldung noch in EÜR und Gesamtumsatz; der Abgleich nennt sie.
 */

const version = vi.hoisted(() => ({ alt: false }));

/** `version.alt`: rechnet wie vor #3862, ein Satz nur der Gegenrechnung fällt weg */
vi.mock("@haben/core", async (importOriginal) => {
  const core = await importOriginal<typeof import("@haben/core")>();
  const ohneSteueranteile: typeof core.ohneSteueranteile = (totals, weggenommen) =>
    core.ohneSteueranteile(totals, version.alt ? weggenommen.filter((s) => totals.taxes.some((t) => t.rate === s.rate)) : weggenommen);
  return { ...core, ohneSteueranteile };
});

describe.skipIf(!testDatabaseUrl)("Abgleich: Zahlungen ohne den neuen Steuersatz (Postgres, #3862)", () => {
  const u = umgebung();
  const { beleg, rechnung, korrektur, verrechne, zahle, voranmeldung, kennzahlen, nichtFaellig, einnahmen, gesamtumsatz, genannt } = neuerSatz(u);

  async function wieFrueher<T>(buchen: () => Promise<T>): Promise<T> {
    version.alt = true;
    try {
      return await buchen();
    } finally {
      version.alt = false;
    }
  }

  async function verrechnet(): Promise<string> {
    const id = await rechnung();
    await verrechne(id, await korrektur(id));
    return id;
  }

  const posten = (was: string, satz: number) => expect.stringMatching(new RegExp(`^Rechnung .+ \\(${was} nach der Verrechnung\\): Entgelt zu ${satz} %$`));

  const alt = { kz81: 108_992, tax81: 20_708, kz86: 0, tax86: 0 };

  it.each(["SKR03", "SKR04"] as const)(
    "%s/ist: die alte Zahlung bleibt, wie sie gebucht ist, und wird genannt; neu zugeordnet stimmt sie",
    async (kontenrahmen) => {
      await firma(u, { kontenrahmen, versteuerung: "ist" });
      const id = await verrechnet();
      const transactionId = await wieFrueher(() => zahle(id, 129_700, "2026-10-05"));

      expect(await kennzahlen(10)).toEqual(alt);
      expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 108_992, vereinnahmteUst: 20_708 });
      expect(await gesamtumsatz()).toBe(108_992);
      expect(await genannt()).toEqual([
        { zeitraum: "2026-10", posten: posten("Zahlung", 19), journal: 108_992, quelle: 100_000 },
        { zeitraum: "2026-10", posten: posten("Zahlung", 7), journal: 0, quelle: 10_000 },
      ]);
      expect(await genannt(2027)).toEqual([]);

      const [zuordnung] = await u.sql<{ id: string }[]>`select id from allocations where transaction_id = ${transactionId}`;
      await u.bank.reverseAllocation(actor, zuordnung!.id, "2026-10-05");
      await u.bank.allocate(actor, { kind: "invoice", transactionId, invoiceId: id, amount: 129_700 });
      expect(await kennzahlen(10)).toEqual(BERICHTIGT);
      expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
      expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 110_000, vereinnahmteUst: 19_700 });
      expect(await genannt()).toEqual([]);
    },
    60_000,
  );

  it("Ist: eine alte Teilzahlung wird genannt, bis die nächste Zahlung den Fehler ausgleicht; ihr Monat bleibt", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await verrechnet();
    await wieFrueher(() => zahle(id, 64_850, "2026-10-05"));
    const oktober = { kz81: 54_496, tax81: 10_354, kz86: 0, tax86: 0 };
    expect(await kennzahlen(10)).toEqual(oktober);
    expect((await genannt()).map((z) => [z.journal, z.quelle])).toEqual([
      [54_496, 50_000],
      [0, 5_000],
    ]);
    await zahle(id, 64_850, "2026-11-05");
    expect(await kennzahlen(10)).toEqual(oktober);
    expect(await kennzahlen(11)).toEqual({ kz81: 45_504, tax81: 8_646, kz86: 10_000, tax86: 700 });
    expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 110_000, vereinnahmteUst: 19_700 });
    expect(await genannt()).toEqual([]);
  }, 60_000);

  it("Ist: ein Forderungsausfall nach einer alten Teilzahlung verdeckt deren Fehler nicht, auch nicht neu zugeordnet; alles neu gebucht stimmt", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await verrechnet();
    const transactionId = await wieFrueher(() => zahle(id, 64_850, "2026-10-05"));
    const ausbuchen = () => u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: id, date: "2026-11-05" });
    await ausbuchen();
    const falsch = [
      { zeitraum: "2026-10", posten: posten("Zahlung", 19), journal: 54_496, quelle: 50_000 },
      { zeitraum: "2026-10", posten: posten("Zahlung", 7), journal: 0, quelle: 5_000 },
    ];
    expect(await genannt()).toEqual(falsch);

    const aufheben = async () => {
      const [zuordnung] = await u.sql<{ id: string }[]>`
        select a.id from allocations a where a.transaction_id = ${transactionId} and a.reverses_id is null
          and not exists (select 1 from allocations r where r.reverses_id = a.id)`;
      await u.bank.reverseAllocation(actor, zuordnung!.id, "2026-10-05");
    };
    const zuordnen = () => u.bank.allocate(actor, { kind: "invoice", transactionId, invoiceId: id, amount: 64_850 });
    await aufheben();
    await zuordnen();
    expect(await genannt()).toEqual(falsch);

    await aufheben();
    const [ausbuchung] = await u.sql<{ id: string }[]>`select id from write_offs where invoice_id = ${id} and reverses_id is null`;
    await u.bank.reverseWriteOff(actor, ausbuchung!.id, "2026-11-05");
    await zuordnen();
    await ausbuchen();
    expect(await kennzahlen(10)).toEqual({ kz81: 50_000, tax81: 9_500, kz86: 5_000, tax86: 350 });
    expect(await genannt()).toEqual([]);
  }, 60_000);

  it("Ist: stellte die Korrektur die ganze Rechnung um, fehlten Steuer und Einnahme; der Abgleich nennt beides", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await beleg([{ netto: 10_000, satz: 1900 }], "2026-09-01");
    await verrechne(id, await korrektur(id));
    await wieFrueher(() => zahle(id, 10_700, "2026-10-05"));
    expect(await kennzahlen(10)).toEqual(NICHTS);
    expect(await einnahmen()).toEqual({});
    // Wie bisher aus den Steuerzeilen der Rechnung: 107,00 € zu 19 %
    expect(await gesamtumsatz()).toBe(8_992);
    expect(await genannt()).toEqual([
      { zeitraum: "2026-10", posten: posten("Zahlung", 7), journal: 0, quelle: 10_000 },
      { zeitraum: "2026", posten: "EÜR: Gewinn nach der DATEV-Formel", journal: 10_700, quelle: 0 },
    ]);
  }, 60_000);

  it("Ist: nach einer alten Teilzahlung auf eine ganz umgestellte Rechnung holt die nächste Zahlung Steuer und Einnahme nach", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await beleg([{ netto: 10_000, satz: 1900 }], "2026-09-01");
    await verrechne(id, await korrektur(id));
    await wieFrueher(() => zahle(id, 3_000, "2026-10-05"));
    await zahle(id, 3_000, "2026-11-05");
    await zahle(id, 4_700, "2026-12-05");
    expect(await kennzahlen(10)).toEqual(NICHTS);
    expect(await kennzahlen(11)).toEqual({ ...NICHTS, kz86: 5_607, tax86: 393 });
    expect(await kennzahlen(12)).toEqual({ ...NICHTS, kz86: 4_393, tax86: 307 });
    expect(await gesamtumsatz()).toBe(10_000);
    expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
    expect(await einnahmen()).toEqual({ einnahmenSteuerpflichtig: 10_000, vereinnahmteUst: 700 });
    expect(await genannt()).toEqual([]);
  }, 60_000);

  it("Ist: 0 % statt 7 %: nach einer alten Teilzahlung ergeben die Zahlungen zusammen das berichtigte Entgelt", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await beleg(
      [
        { netto: 100_000, satz: 1900 },
        { netto: 10_000, satz: 700 },
      ],
      "2026-09-01",
    );
    const auf0 = await beleg(
      [
        { netto: -10_000, satz: 700 },
        { netto: 10_000, satz: 0 },
      ],
      "2026-09-10",
      id,
    );
    await verrechne(id, auf0, 700);
    await wieFrueher(() => zahle(id, 64_500, "2026-10-05"));
    expect(await voranmeldung(10)).toMatchObject({ kz81: 54_202, tax81: 10_298, kz86: 0, kz87: 0 });
    await zahle(id, 64_500, "2026-11-05");
    expect(await voranmeldung(11)).toMatchObject({ kz81: 45_798, tax81: 8_702, kz86: 0, kz87: 10_000 });
    expect(await nichtFaellig()).toEqual({ 1900: 0, 700: 0 });
    expect(await genannt()).toEqual([]);
  }, 60_000);

  it("Ist: auch die alte Zahlung auf eine Teilleistung wird genannt; sie hat keinen Anzahlungsplan", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await rechnung({ variant: "abschlag", advanceType: "teilleistung", serviceFrom: "2026-08-01", serviceTo: "2026-08-31" });
    await verrechne(id, await korrektur(id));
    await wieFrueher(() => zahle(id, 129_700, "2026-10-05"));
    expect(await genannt()).toEqual([
      { zeitraum: "2026-10", posten: posten("Zahlung", 19), journal: 108_992, quelle: 100_000 },
      { zeitraum: "2026-10", posten: posten("Zahlung", 7), journal: 0, quelle: 10_000 },
    ]);
  }, 60_000);

  it("Ist: eine Bareinnahme von früher wird genannt, nach ihrem Storno nicht mehr", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    const id = await verrechnet();
    const bar = await wieFrueher(() => u.bank.createCashInvoiceEntry(actor, { invoiceId: id, date: "2026-10-05", amount: 129_700 }, "2026-10-05"));
    expect(await genannt()).toHaveLength(2);
    await u.bank.reverseCashEntry(actor, bar.id, "2026-10-06");
    expect(await genannt()).toEqual([]);
  }, 60_000);

  it("Soll: genannt wird der Forderungsausfall von früher, nicht die Zahlung (sie meldet nichts)", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
    const bezahlt = await verrechnet();
    await wieFrueher(() => zahle(bezahlt, 129_700, "2026-10-05"));
    expect(await genannt()).toEqual([]);
    const ausgefallen = await verrechnet();
    await wieFrueher(() => u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: ausgefallen, date: "2026-11-05" }));
    expect(await genannt()).toEqual([
      { zeitraum: "2026-11", posten: posten("Ausbuchung", 19), journal: 108_992, quelle: 100_000 },
      { zeitraum: "2026-11", posten: posten("Ausbuchung", 7), journal: 0, quelle: 10_000 },
    ]);
  }, 60_000);

  it("Soll: ein Forderungsausfall nach einer alten Teilzahlung mindert nur seinen Anteil, nichts wird genannt", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "soll" });
    const id = await verrechnet();
    await wieFrueher(() => zahle(id, 64_850, "2026-10-05"));
    await u.bank.writeOff(actor, { kind: "forderungsausfall", invoiceId: id, date: "2026-11-05" });
    expect(await kennzahlen(11)).toEqual({ kz81: -50_000, tax81: -9_500, kz86: -5_000, tax86: -350 });
    expect(await genannt()).toEqual([]);
  }, 60_000);

  it("Ist: nicht genannt werden Zahlungen mit dem neuen Satz und Zahlungen vor der Verrechnung", async () => {
    await firma(u, { kontenrahmen: "SKR03", versteuerung: "ist" });
    await zahle(await verrechnet(), 129_700, "2026-10-05");
    const vorher = await rechnung();
    await zahle(vorher, 59_500, "2026-09-05");
    await verrechne(vorher, await korrektur(vorher));
    expect(await genannt()).toEqual([]);
  }, 60_000);
});
