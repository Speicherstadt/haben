import { addDays, DARLEHEN_KONTEN } from "@haben/core";
import { parseDatevBuchungsstapel } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { today } from "../../today.ts";

/*
 * Bestand der Darlehen zu einem Datum (#325): Nacherfassung, Aufhebung und Sondertilgung ändern nur die Zeit ab ihrem Tag,
 * eine Tilgung übersteigt den Bestand an keinem Tag. Bei Bilanzierung der Vergleich mit dem Journal samt Eröffnung; eine
 * Umgliederung von Hand ändert weder Schuld noch EÜR und steht im DATEV-Stapel.
 */

const GELD = { SKR03: { bank: "1200", kapital: "0800" }, SKR04: { bank: "1800", kapital: "2900" } } as const;

describe.skipIf(!testDatabaseUrl)("Bestand der Darlehen zu einem Datum (Postgres, #325)", () => {
  let sql: postgres.Sql;
  let bank: typeof import("./index.ts");
  let manual: typeof import("../buchhaltung/manual.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let datev: typeof import("../auswertungen/datev-export.ts");
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    manual = await import("../buchhaltung/manual.ts");
    reports = await import("../auswertungen/reports.ts");
    datev = await import("../auswertungen/datev-export.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  let konto = "";

  async function firma(rechtsform: "gmbh" | "einzelunternehmen", kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await leeren(sql)`truncate allocations, loans, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, year_closings,
      company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform,
                                   datev_berater_nr, datev_mandant_nr)
      values (1, 'Nordlicht Software', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB',
              ${kontenrahmen}, ${versteuerung}, ${rechtsform}, '29098', '55003')`;
    konto = (await bank.createAccount(actor, { name: "Geschäftskonto", iban: "DE89370400440532013000" })).id;
  }

  /** Bankumsatz als Auszahlung (+) oder Tilgung (−) zuordnen */
  async function zahlung(loanId: string, bookingDate: string, amount: number) {
    const purpose = `Darlehen ${crypto.randomUUID()}`;
    await bank.umsatzEintragen(actor, { id: crypto.randomUUID(), bankAccountId: konto, bookingDate, amount, counterpartyName: "Hausbank", purpose });
    const [umsatz] = await sql<{ id: string }[]>`select id from bank_transactions where purpose = ${purpose}`;
    await bank.allocate(actor, {
      kind: "darlehen",
      transactionId: umsatz!.id,
      amount,
      darlehen: { loanId, part: amount > 0 ? "auszahlung" : "tilgung" },
    });
    return (await sql<{ id: string }[]>`select id from allocations where transaction_id = ${umsatz!.id}`)[0]!.id;
  }

  const uebernommen = (stichtag: string) =>
    bank.createLoan(actor, { name: "Hausbank", lender: "bank", term: "bis5", purpose: "betrieb", openingBalance: 20_000_00, openingDate: stichtag });
  const neu = () => bank.createLoan(actor, { name: "Neu", lender: "sonstige", term: "ohne", purpose: "betrieb", openingBalance: 0, openingDate: null });
  const bestand = async (tag: string) => (await bank.loansAt(tag)).map((l) => l.balance);

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)("%s, %s: Nacherfassung, Sondertilgung und Aufhebung ändern nur die Zeit ab ihrem Tag", async (kr, versteuerung) => {
    await firma("einzelunternehmen", kr, versteuerung);
    const loanId = await uebernommen("2025-12-31");
    await zahlung(loanId, "2026-01-31", -800_00);
    const sonder = await zahlung(loanId, "2026-03-31", -5_000_00);
    expect(await bestand("2025-12-30")).toEqual([null]);
    expect(await bestand("2025-12-31")).toEqual([20_000_00]);
    expect(await bestand("2026-01-31")).toEqual([19_200_00]);
    expect(await bestand("2026-03-31")).toEqual([14_200_00]);
    // Die Rate vom Februar kommt später dazu: Januar bleibt
    await zahlung(loanId, "2026-02-28", -800_00);
    expect(await bestand("2026-02-27")).toEqual([19_200_00]);
    expect(await bestand("2026-02-28")).toEqual([18_400_00]);
    expect(await bestand("2026-03-31")).toEqual([13_400_00]);
    // Aufgehoben wird heute; der Bestand davor bleibt, wie er im Journal steht
    await bank.reverseAllocation(actor, sonder);
    expect(await bestand(addDays(today(), -1))).toEqual([13_400_00]);
    expect(await bestand(today())).toEqual([18_400_00]);
    expect((await bank.listLoans())[0]?.balance).toBe(18_400_00);
    // EÜR: weder Übernahme noch Tilgung zählen, und ein Abgleich mit dem Journal entfällt
    const euer = await reports.euerForYear(2026);
    expect([euer.totalEinnahmen, euer.totalAusgaben]).toEqual([0, 0]);
    expect(await bank.darlehenAbweichungen("2026-03-31")).toEqual([]);
  });

  it("eine Tilgung übersteigt den Bestand an keinem Tag: nicht vor der Auszahlung, nicht auf Kosten einer späteren Tilgung", async () => {
    await firma("einzelunternehmen", "SKR03", "ist");
    const loanId = await neu();
    await zahlung(loanId, "2026-04-01", 1_000_00);
    await expect(zahlung(loanId, "2026-03-15", -100_00)).rejects.toThrow(/höher als der Bestand des Darlehens am 15\.03\.2026 \(0,00\s€\)/);
    await zahlung(loanId, "2026-05-01", -900_00);
    await zahlung(loanId, "2026-08-01", 5_000_00);
    // Heute stehen 5.100 € offen, im Mai waren es nur noch 100 €
    await expect(zahlung(loanId, "2026-04-15", -200_00)).rejects.toThrow(/am 01\.05\.2026 \(100,00\s€\)/);
    await zahlung(loanId, "2026-04-15", -100_00);
    expect(await bestand("2026-05-01")).toEqual([0]);
    expect(await bestand("2026-08-01")).toEqual([5_000_00]);
  });

  it("eine Auszahlung am Tag der Zahlung aufheben geht nicht, solange nur eine spätere Auszahlung die Tilgung deckt; heute schon", async () => {
    await firma("einzelunternehmen", "SKR04", "soll");
    const loanId = await neu();
    const erste = await zahlung(loanId, "2026-04-01", 1_000_00);
    await zahlung(loanId, "2026-05-01", -900_00);
    await zahlung(loanId, "2026-08-01", 5_000_00);
    // Rückwirkend stünde das Darlehen von Mai bis August mit 900 € im Minus
    await expect(bank.reverseAllocation(actor, erste, "2026-04-01")).rejects.toThrow(/„Neu“ höher als der Bestand; hebe zuerst die Tilgungen auf/);
    expect(await bestand("2026-05-01")).toEqual([100_00]);
    // Heute decken die 5.000 € vom August die Tilgung
    await bank.reverseAllocation(actor, erste);
    expect(await bestand("2026-05-01")).toEqual([100_00]);
    expect(await bestand(today())).toEqual([4_100_00]);
  });

  it("Seite Darlehen: Bestand und Abgleich zum gewählten Tag, ohne Tag der heutige", async () => {
    await firma("gmbh", "SKR04", "ist");
    const loanId = await uebernommen("2024-12-31");
    await zahlung(loanId, "2025-02-28", -800_00);
    await zahlung(loanId, "2026-01-31", -1_200_00);
    const damals = await bank.darlehenAnsicht("2025-02-28");
    expect(damals.loans.map((l) => [l.name, l.bestand])).toEqual([["Hausbank", 19_200_00]]);
    expect(damals.abweichungen).toEqual([expect.stringMatching(/^Zum 28\.02\.2025 .*19\.200,00\s€.*-800,00\s€/)]);
    const heute = await bank.darlehenAnsicht(null);
    expect(heute.loans.map((l) => l.bestand)).toEqual([18_000_00]);
    expect(heute.abweichungen).toEqual([expect.stringMatching(/18\.000,00\s€.*-2\.000,00\s€/)]);
    // Vor der Übernahme kennt Haben den Bestand nicht und vergleicht nichts
    const davor = await bank.darlehenAnsicht("2024-12-30");
    expect(davor.loans.map((l) => l.bestand)).toEqual([null]);
    expect(davor.abweichungen).toEqual([]);
  });

  it("Umsatz erst falsch, dann richtig zugeordnet: Für die Grenze zählt der Tag der Zahlung, nicht der Wiederzuordnung", async () => {
    await firma("einzelunternehmen", "SKR03", "ist");
    // Auszahlung vom Januar zuerst dem falschen Darlehen zugeordnet, heute aufgehoben und richtig zugeordnet: Sie wirkt ab heute
    const falsch = await bank.createLoan(actor, { name: "Falsch", lender: "bank", term: "ohne", purpose: "betrieb", openingBalance: 0, openingDate: null });
    const auszahlung = await zahlung(falsch, "2026-01-10", 10_000_00);
    await bank.reverseAllocation(actor, auszahlung);
    const loanId = await neu();
    const [umsatz] = await sql<{ id: string }[]>`select transaction_id as id from allocations where id = ${auszahlung}`;
    await bank.allocate(actor, { kind: "darlehen", transactionId: umsatz!.id, amount: 10_000_00, darlehen: { loanId, part: "auszahlung" } });
    await zahlung(loanId, "2026-02-28", -800_00);
    // Eine Tilgung lässt sich auch rückwirkend aufheben, obwohl die Auszahlung im Journal erst ab heute steht
    await bank.reverseAllocation(actor, await zahlung(loanId, "2026-03-31", -700_00), "2026-03-31");
    expect((await bank.listLoans()).find((l) => l.id === loanId)?.balance).toBe(9_200_00);

    // Schlussrate am falschen Umsatz gebucht, heute aufgehoben, dann am richtigen vom selben Tag
    const zweites = await uebernommen("2025-12-31");
    await bank.reverseAllocation(actor, await zahlung(zweites, "2026-06-30", -20_000_00));
    await zahlung(zweites, "2026-06-30", -20_000_00);
    expect((await bank.listLoans()).find((l) => l.id === zweites)?.balance).toBe(0);
  });

  it("Aufheben rechnet wie das Buchen mit dem Tag der Zahlung: Eine heute umgehängte Auszahlung deckt die Tilgungen davor", async () => {
    await firma("einzelunternehmen", "SKR04", "soll");
    const falsch = await bank.createLoan(actor, { name: "Falsch", lender: "bank", term: "ohne", purpose: "betrieb", openingBalance: 0, openingDate: null });
    const umgehaengt = await zahlung(falsch, "2026-01-10", 10_000_00);
    await bank.reverseAllocation(actor, umgehaengt);
    const loanId = await neu();
    const [umsatz] = await sql<{ id: string }[]>`select transaction_id as id from allocations where id = ${umgehaengt}`;
    await bank.allocate(actor, { kind: "darlehen", transactionId: umsatz!.id, amount: 10_000_00, darlehen: { loanId, part: "auszahlung" } });
    await zahlung(loanId, "2026-02-28", -800_00);
    // Die zweite Auszahlung gehört nicht hierher; ohne sie decken die 10.000 € vom Januar die Tilgung weiter
    const zuViel = await zahlung(loanId, "2026-06-01", 5_000_00);
    await bank.reverseAllocation(actor, zuViel, "2026-06-01");
    expect((await bank.listLoans()).find((l) => l.id === loanId)?.balance).toBe(9_200_00);
  });

  it.each([
    ["SKR03", "soll"],
    ["SKR04", "ist"],
  ] as const)("GmbH, %s, %s: Bestand gegen Journal samt Eröffnung, auch nach dem Jahreswechsel und einer Umgliederung", async (kr, versteuerung) => {
    await firma("gmbh", kr, versteuerung);
    const k = DARLEHEN_KONTEN[kr].bank;
    const loanId = await uebernommen("2024-12-31");
    await zahlung(loanId, "2025-02-28", -800_00);
    // Ohne Restschuld in der Eröffnung steht im Journal nur die Tilgung
    expect(await bank.darlehenAbweichungen("2025-12-31")).toMatchObject([{ geber: "bank", darlehen: 19_200_00, journal: -800_00 }]);
    // Vor der ersten Buchung gibt es nichts zu vergleichen
    expect(await bank.darlehenAbweichungen("2024-12-31")).toEqual([]);
    const buchen = (kind: "eroeffnung" | "umbuchung", date: string, soll: string, haben: string, betrag: number) =>
      manual.createManualEntry(
        actor,
        {
          kind,
          date,
          description: "Darlehen Hausbank",
          lines: [
            { account: soll, debit: betrag, credit: 0 },
            { account: haben, debit: 0, credit: betrag },
          ],
        },
        "2026-12-01",
      );
    await buchen("eroeffnung", "2025-01-01", GELD[kr].bank, k.bis5, 20_000_00);
    for (const tag of ["2025-01-01", "2025-02-27", "2025-12-31", "2026-06-30"]) expect(await bank.darlehenAbweichungen(tag), tag).toEqual([]);
    // Was 2026 fällig wird, zum Jahresende auf das Konto „bis 1 Jahr“ und am 1. Januar zurück
    await buchen("umbuchung", "2025-12-31", k.bis5, k.bis1, 9_600_00);
    await buchen("umbuchung", "2026-01-01", k.bis1, k.bis5, 9_600_00);
    await zahlung(loanId, "2026-01-31", -800_00);
    for (const tag of ["2025-12-31", "2026-01-31"]) expect(await bank.darlehenAbweichungen(tag), tag).toEqual([]);
    expect(await bestand("2025-12-31")).toEqual([19_200_00]);
    // Eine Schuld ohne Darlehen in Haben fällt auf
    await buchen("umbuchung", "2026-02-01", GELD[kr].kapital, k.ohne, 1_000_00);
    expect(await bank.darlehenAbweichungen("2026-02-01")).toMatchObject([{ darlehen: 18_400_00, journal: 19_400_00 }]);
  });

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)("EÜR, %s, %s: Umgliederung als freie Buchung ohne Wirkung auf Gewinn und Bestand, im DATEV-Stapel enthalten", async (kr, versteuerung) => {
    await firma("einzelunternehmen", kr, versteuerung);
    const k = DARLEHEN_KONTEN[kr].bank;
    const loanId = await uebernommen("2025-12-31");
    await zahlung(loanId, "2026-01-31", -800_00);
    const lines = [
      { account: k.bis5, debit: 9_600_00, credit: 0 },
      { account: k.bis1, debit: 0, credit: 9_600_00 },
    ];
    await manual.createManualEntry(actor, { date: "2026-02-01", description: "Restlaufzeit bis 1 Jahr", lines }, "2026-12-01");
    const euer = await reports.euerForYear(2026);
    expect([euer.totalEinnahmen, euer.totalAusgaben]).toEqual([0, 0]);
    expect(await bestand("2026-02-01")).toEqual([19_200_00]);
    const stapel = parseDatevBuchungsstapel((await datev.datevExport(2026)).bytes);
    expect(stapel.bookings.map((b) => [b.account, b.contraAccount, b.amount, b.side])).toContainEqual([k.bis5, k.bis1, 9_600_00, "S"]);
  });
});
