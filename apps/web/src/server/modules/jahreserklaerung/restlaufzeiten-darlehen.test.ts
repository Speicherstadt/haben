import { DARLEHEN_KONTEN, VERMERK } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Restlaufzeit der Darlehen aus Haben zum Bilanzstichtag (#325, § 268 Abs. 5 Satz 1 HGB): je Jahr neu aufgeteilt, ohne
 * Umbuchung. Der Kontoname („1 bis 5 Jahre“) ist nur der Vorschlag, weil von einem Ratenkredit in der Regel ein Teil im
 * Folgejahr fällig ist.
 */
describe.skipIf(!testDatabaseUrl)("Restlaufzeit der Darlehen zum Bilanzstichtag (Postgres, #325)", () => {
  let sql: postgres.Sql;
  let restlaufzeiten: typeof import("./restlaufzeiten.ts");
  let bank: typeof import("../bank/index.ts");
  let manual: typeof import("../buchhaltung/manual.ts");
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    restlaufzeiten = await import("./restlaufzeiten.ts");
    bank = await import("../bank/index.ts");
    manual = await import("../buchhaltung/manual.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** GmbH mit übernommenem Darlehen über 20.000 € zum 31.12.2024, eröffnet am 01.01.2025, 800 € Tilgung im Monat */
  async function aufbauen(kr: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await leeren(sql)`truncate allocations, loans, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, year_closings,
      residual_terms, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht GmbH', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', ${kr}, ${versteuerung}, 'gmbh')`;
    const loanId = await bank.createLoan(actor, {
      ...{ name: "Hausbank", lender: "bank", term: "bis5", purpose: "betrieb" },
      ...{ openingBalance: 20_000_00, openingDate: "2024-12-31" },
    });
    const { id: konto } = await bank.createAccount(actor, { name: "Geschäftskonto", iban: "DE89370400440532013000" });
    const tilgen = async (bookingDate: string, amount: number) => {
      const purpose = `Rate ${bookingDate}`;
      await bank.umsatzEintragen(actor, { id: crypto.randomUUID(), bankAccountId: konto, bookingDate, amount, counterpartyName: "Hausbank", purpose });
      const [umsatz] = await sql<{ id: string }[]>`select id from bank_transactions where purpose = ${purpose}`;
      await bank.allocate(actor, { kind: "darlehen", transactionId: umsatz!.id, amount, darlehen: { loanId, part: "tilgung" } });
    };
    return { loanId, tilgen };
  }

  const eroeffnen = (soll: string, haben: string, betrag: number) =>
    manual.createManualEntry(
      actor,
      {
        ...{ kind: "eroeffnung", date: "2025-01-01", description: "Eröffnungsbilanz" },
        lines: [
          { account: soll, debit: betrag, credit: 0 },
          { account: haben, debit: 0, credit: betrag },
        ],
      },
      "2026-12-01",
    );

  const vermerke = async (year: number, kr: "SKR03" | "SKR04") => {
    const v = await restlaufzeiten.bilanzVermerkeFuer(year, kr);
    const betrag = (liste: typeof v.jahr | null, label: string) => liste?.find((z) => z.label === label)?.betrag;
    const beide = (liste: typeof v.jahr | null) => [betrag(liste, VERMERK.verbindlichkeitenBis1Jahr), betrag(liste, VERMERK.verbindlichkeitenUeber1Jahr)];
    return { jahr: beide(v.jahr), vorjahr: beide(v.vorjahr), maengel: v.maengel };
  };

  it.each([
    ["SKR03", "ist", "1200"],
    ["SKR04", "soll", "1800"],
  ] as const)("%s, %s: jedes Jahr neu aufgeteilt, Konto und Journal bleiben", async (kr, versteuerung, geld) => {
    const { tilgen } = await aufbauen(kr, versteuerung);
    const konto = DARLEHEN_KONTEN[kr].bank.bis5;
    await eroeffnen(geld, konto, 20_000_00);
    await tilgen("2025-06-30", -800_00);
    const zeile = async (year: number) => (await restlaufzeiten.restlaufzeitenAnsicht(year))?.jahr.zeilen.find((z) => z.account === konto);
    expect(await zeile(2025)).toMatchObject({ eingabe: true, betrag: 19_200_00, vorschlag: 19_200_00 });
    expect((await zeile(2025))?.grund).toMatch(/„Hausbank“ \(19\.200,00\s€\).*nach dem 31\.12\.2026/);

    // 2026 sind 9.600 € fällig
    await restlaufzeiten.saveRestlaufzeiten(actor, 2025, {
      jahr: [{ account: konto, ueber1Jahr: 9_600_00 }],
      vorjahr: [{ account: konto, ueber1Jahr: 19_200_00 }],
    });
    expect(await vermerke(2025, kr)).toEqual({ jahr: [9_600_00, 9_600_00], vorjahr: [800_00, 19_200_00], maengel: [] });
    expect(await restlaufzeiten.ebilanzDavon(2025, kr)).toMatchObject({
      "bs.eqLiab.liab.bank.upTo1year": 9_600_00,
      "bs.eqLiab.liab.bank.above1year": 9_600_00,
    });

    // Ein Jahr später mit Sondertilgung: neue Aufteilung, der Vorjahresstichtag gilt weiter
    const vorher = await sql`select id, account, debit, credit from journal_lines order by id`;
    await tilgen("2026-06-30", -9_600_00);
    await tilgen("2026-07-31", -5_000_00);
    expect(await zeile(2026)).toMatchObject({ eingabe: true, betrag: 4_600_00 });
    const ansicht = await restlaufzeiten.restlaufzeitenAnsicht(2026);
    expect(ansicht?.jahr.stand).toBe("fehlt");
    expect(ansicht?.vorjahr).toMatchObject({ stand: "bestaetigt", abweichungen: [] });
    await restlaufzeiten.saveRestlaufzeiten(actor, 2026, {
      jahr: [{ account: konto, ueber1Jahr: 0 }],
      vorjahr: [{ account: konto, ueber1Jahr: 9_600_00 }],
    });
    expect(await vermerke(2026, kr)).toEqual({ jahr: [4_600_00, 0], vorjahr: [9_600_00, 9_600_00], maengel: [] });
    expect((await vermerke(2025, kr)).jahr).toEqual([9_600_00, 9_600_00]);
    // Keine Umbuchung: Die Zeilen des Vorjahres stehen unverändert, neu sind nur die zwei Tilgungen
    const nachher = await sql`select id, account, debit, credit from journal_lines order by id`;
    expect(nachher).toEqual(expect.arrayContaining([...vorher]));
    expect(nachher).toHaveLength(vorher.length + 4);
    expect((await sql`select term from loans`).map((l) => l.term)).toEqual(["bis5"]);
  });

  it("von Hand umgegliedert (docs/bank-steuern-darlehen.md): Vorschläge laut Konto, keine Abweichung", async () => {
    const { tilgen } = await aufbauen("SKR03", "ist");
    await eroeffnen("1200", "0640", 20_000_00);
    await tilgen("2025-06-30", -800_00);
    const lines = [
      { account: "0640", debit: 9_600_00, credit: 0 },
      { account: "0631", debit: 0, credit: 9_600_00 },
    ];
    await manual.createManualEntry(actor, { date: "2025-12-31", description: "Restlaufzeit bis 1 Jahr", lines }, "2026-12-01");
    const { jahr } = (await restlaufzeiten.restlaufzeitenAnsicht(2025))!;
    expect(jahr.abweichungen).toEqual([]);
    expect(jahr.zeilen.find((z) => z.account === "0640")).toMatchObject({ eingabe: true, betrag: 9_600_00, vorschlag: 9_600_00 });
    expect(jahr.zeilen.find((z) => z.account === "0631")).toMatchObject({ eingabe: false, betrag: 9_600_00, vorschlag: 0 });
  });

  it("ohne Restschuld in der Eröffnung: Hinweis auf die fehlende Restschuld, keine Forderung mit Restlaufzeit", async () => {
    const { tilgen } = await aufbauen("SKR03", "soll");
    await tilgen("2025-06-30", -800_00);
    const { jahr } = (await restlaufzeiten.restlaufzeitenAnsicht(2025))!;
    expect(jahr.abweichungen).toHaveLength(1);
    expect(jahr.abweichungen[0]).toMatch(/19\.200,00\s€.*-800,00\s€.*fehlt die Restschuld in der Eröffnung/);
    expect(jahr.zeilen.find((z) => z.account === "0640")).toMatchObject({ eingabe: false, vorschlag: 0 });
  });

  it("im Jahr abbezahlt, ohne Restschuld in der Eröffnung: ebenso keine Forderung mit mehr als einem Jahr", async () => {
    const { tilgen } = await aufbauen("SKR04", "ist");
    await tilgen("2025-06-30", -20_000_00);
    const { jahr } = (await restlaufzeiten.restlaufzeitenAnsicht(2025))!;
    expect(jahr.abweichungen).toHaveLength(1);
    expect(jahr.abweichungen[0]).toMatch(/^Zum 31\.12\.2025 .* 0,00\s€.*-20\.000,00\s€/);
    const zeile = jahr.zeilen.find((z) => z.account === "3160");
    expect(zeile).toMatchObject({ art: "forderung", betrag: 20_000_00, eingabe: false, vorschlag: 0 });
    expect(zeile?.grund).toContain("fehlt die Restschuld in der Eröffnung");
  });

  it("eine Bestätigung von vor dem Darlehen in Haben gilt nicht weiter", async () => {
    const { tilgen } = await aufbauen("SKR04", "ist");
    await eroeffnen("1800", "3160", 20_000_00);
    await tilgen("2025-06-30", -800_00);
    // Stand vor #325: Das Konto war fest, gespeichert ist es deshalb nicht
    await sql`insert into residual_terms (year, data) values (2025, '{"jahr": [], "vorjahr": []}')`;
    expect((await restlaufzeiten.restlaufzeitenAnsicht(2025))?.jahr.stand).toBe("geaendert");
    expect((await vermerke(2025, "SKR04")).maengel[0]).toContain("neu bestätigen");
  });
});
