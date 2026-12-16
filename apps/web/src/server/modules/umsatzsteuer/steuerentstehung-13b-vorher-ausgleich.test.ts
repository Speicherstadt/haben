import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { faelle13b, leer13b } from "../auswertungen/test-13b-vorher.ts";

/*
 * § 13b mit Leistung nach dem Belegmonat (#2181): Storno, Aufhebung, Verrechnung und Kursdifferenz. Sie laufen über die
 * Wege, die auch die geparkte Vorsteuer aus #693 nimmt; die Umbuchung der Steuer nach § 13b muss dabei mitgehen, auch die
 * Bemessungsgrundlage einer umgekehrten Umbuchung (Kz 46). Erfundener Fall wie in steuerentstehung-13b-vorher.test.ts.
 */
describe.skipIf(!testDatabaseUrl)("§ 13b mit Leistung nach dem Belegmonat: Storno und Ausgleich (#2181)", () => {
  let sql: postgres.Sql;
  let f: ReturnType<typeof faelle13b>;
  let bank: typeof import("../bank/index.ts");
  let cancellation: typeof import("../belege/cancellation.ts");
  const actor = "entstehung-13b-ausgleich";

  beforeAll(async () => {
    sql = await setupTestDb();
    f = faelle13b(sql, actor);
    bank = await import("../bank/index.ts");
    cancellation = await import("../belege/cancellation.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  const voll = { ...leer13b, kz46: 100_000, kz47: 19_000, kz67: 19_000 };
  const halb = { ...leer13b, kz46: 50_000, kz47: 9_500, kz67: 9_500 };

  it("Storno vor der Ausführung ohne Zahlung: im Dezember netto nichts, auch Kz 46 nicht", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-11-20" });
    await cancellation.cancelDocument(actor, id, { reason: "falscher Beleg" }, "2026-11-25");
    expect(await f.monat(2026, 11)).toEqual(leer13b);
    expect(await f.monat(2026, 12)).toEqual(leer13b);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  for (const kleinunternehmer of [false, true]) {
    it(`Storno vor der Ausführung nach Teilzahlung im Dezember${kleinunternehmer ? ", Kleinunternehmer" : ""}: kein Monat behält etwas`, async () => {
      await f.firma({ kleinunternehmer });
      const id = await f.beleg({ datum: "2026-11-20" });
      const zuordnung = await f.zahlung(id, -50_000, "2026-12-05");
      await cancellation.cancelDocument(actor, id, { reason: "falscher Beleg", allocationIds: [zuordnung] }, "2026-12-10");
      expect(await f.monat(2026, 11)).toEqual(leer13b);
      expect(await f.monat(2026, 12)).toEqual(leer13b);
      expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    });
  }

  it("Storno nach der Ausführung, November und Dezember gemeldet: Dezember bleibt, Januar mindert", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-11-20" });
    for (const month of [11, 12])
      await sql`insert into vat_returns (year, month, kz83, status, source, sent_at, locked_at) values (2026, ${month}, 0, 'sent', 'manuell', now(), now())`;
    await cancellation.cancelDocument(actor, id, { reason: "falscher Beleg" }, "2027-01-15");
    expect(await f.monat(2026, 12)).toEqual(voll);
    expect(await f.monat(2027, 1)).toEqual({ ...leer13b, kz46: -100_000, kz47: -19_000, kz67: -19_000 });
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    expect(await f.erlaeuterung(2027, 1)).toEqual([{ date: "2027-01-15", base: -100_000, tax: -19_000, deductible: -19_000 }]);
  });

  it("Aufhebung der Zuordnung vor der Ausführung: der Anteil geht zurück und kommt mit dem Dezember", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-11-20" });
    const zuordnung = await f.zahlung(id, -100_000, "2026-11-25");
    await bank.reverseAllocation(actor, zuordnung, "2026-11-28");
    expect(await f.monat(2026, 11)).toEqual(leer13b);
    expect(await f.monat(2026, 12)).toEqual(voll);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  // Eine Zahlung nach der Ausführung ist keine Vorauszahlung, auch wenn sie im Bankabgleich zuerst zugeordnet wird
  it("Zahlung vom Januar zuerst zugeordnet, dann die vom November: je die Hälfte im November und im Dezember", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-11-20" });
    await f.zahlung(id, -50_000, "2027-01-10");
    await f.zahlung(id, -50_000, "2026-11-25");
    expect([await f.monat(2026, 11), await f.monat(2026, 12), await f.monat(2027, 1)]).toEqual([halb, halb, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Zahlung vom Dezember zuerst zugeordnet, dann die vom November, Leistung im Februar: je die Hälfte im November und im Dezember", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-11-20", von: "2027-02-01", bis: "2027-02-28" });
    await f.zahlung(id, -50_000, "2026-12-05");
    await f.zahlung(id, -50_000, "2026-11-25");
    expect([await f.monat(2026, 11), await f.monat(2026, 12), await f.monat(2027, 2)]).toEqual([halb, halb, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Zuordnung vom November erst im Januar aufgehoben: November bleibt, Januar netto nichts, Parkkonten leer", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-11-20" });
    const zuordnung = await f.zahlung(id, -100_000, "2026-11-25");
    await bank.reverseAllocation(actor, zuordnung, "2027-01-10");
    expect([await f.monat(2026, 11), await f.monat(2026, 12), await f.monat(2027, 1)]).toEqual([voll, leer13b, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  // Die Aufhebung wirkt an ihrem Tag (#782): Bis zur Ausführung war beides gezahlt, mehr als die ganze Steuer entsteht nie
  it("Zahlung vom 25.11. im Januar aufgehoben, Zahlung vom 27.11. nachgereicht: November die ganze Steuer, nicht mehr", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-11-20" });
    const zuordnung = await f.zahlung(id, -50_000, "2026-11-25");
    await bank.reverseAllocation(actor, zuordnung, "2027-01-10");
    await f.zahlung(id, -50_000, "2026-11-27");
    expect(await f.monat(2026, 11)).toEqual(voll);
  });

  // Falscher Umsatz zugeordnet und im Januar berichtigt: Die Steuer ist im November ganz entstanden, Dezember und Januar
  // bleiben leer. Die nachgereichte Zuordnung darf die Freigabe vom Januar nicht in den Dezember verschieben
  it("Zuordnung vom 25.11. im Januar aufgehoben, dann die vom 27.11. zugeordnet: Dezember und Januar bleiben leer", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-11-20" });
    const falsch = await f.zahlung(id, -100_000, "2026-11-25");
    await bank.reverseAllocation(actor, falsch, "2027-01-10");
    await f.zahlung(id, -100_000, "2026-11-27");
    expect([await f.monat(2026, 11), await f.monat(2026, 12), await f.monat(2027, 1)]).toEqual([voll, leer13b, leer13b]);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  it("Verrechnung mit einer Gutschrift vor der Ausführung: ihr Anteil im Monat der Verrechnung", async () => {
    await f.firma();
    const rechnung = await f.beleg({ datum: "2026-09-20", von: "2026-10-01", bis: "2026-10-31" });
    const gutschrift = await f.beleg({ datum: "2026-09-22", von: null, bis: null, netto: -20_000 });
    await bank.settleDocuments(actor, { documentId: rechnung, counterDocumentId: gutschrift, amount: 20_000, date: "2026-09-25", note: "Gutschrift" });
    // September: der verrechnete Anteil der Rechnung (200,00 €) und die Gutschrift selbst heben sich auf
    expect(await f.monat(2026, 9)).toEqual(leer13b);
    expect(await f.monat(2026, 10)).toEqual({ ...leer13b, kz46: 80_000, kz47: 15_200, kz67: 15_200 });
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
  });

  // Entscheidung des Maintainers: Ist die Rechnung in ihrer Währung vor der Ausführung ganz bezahlt und der Rest in Euro als
  // Kursdifferenz ausgebucht, ist das Entgelt voll vereinnahmt. „Insoweit“ in § 13b Abs. 4 Satz 2 UStG bezieht sich auf das
  // Entgelt: die ganze Steuer im Monat der Zahlung. Anders als die Vorsteuer aus #693, wo die Kursdifferenz nichts zieht.
  it("Kursdifferenz (SEK) bei voller Zahlung vor der Ausführung: die ganze Steuer im Monat der Zahlung", async () => {
    await f.firma();
    const id = await f.beleg({ datum: "2026-11-20", netto: 1_125_000, fremd: { currency: "SEK", exchangeRate: "11,25" } });
    const [doc] = await sql`select net, tax, gross from documents where id = ${id}`;
    expect({ net: doc!.net, tax: doc!.tax, gross: doc!.gross }).toEqual({ net: 100_000, tax: 19_000, gross: 100_000 });
    const umsatz = await f.bankumsatz(-98_000, "2026-11-25");
    await bank.allocateWithRest(actor, { transactionId: umsatz, target: { kind: "document", documentId: id }, rest: "kursdifferenz" });
    expect(await f.monat(2026, 11)).toEqual(voll);
    expect(await f.monat(2026, 12)).toEqual(leer13b);
    expect(await f.parkstand()).toEqual({ ust: 0, vorsteuer: 0 });
    // Der Anteil der Kursdifferenz steht in ihrer eigenen Buchung, am Tag der Zahlung
    const [kurs] = await sql`select coalesce(sum(l.credit - l.debit), 0)::int as steuer from journal_lines l join journal_entries e on e.id = l.entry_id
      where e.source_type = 'ausbuchung' and l.account = '1787'`;
    expect(kurs!.steuer).toBe(380);
  });
});
