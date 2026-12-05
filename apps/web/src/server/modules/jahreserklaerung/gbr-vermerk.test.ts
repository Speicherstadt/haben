import { unzipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Abgegebenes Jahr der GbR (#639, Punkt 2 von enricofranke): Der Vermerk der Anlage EÜR schreibt den Verteilungsschlüssel
 * fest (ohne gespeicherten Schlüssel gleiche Teile, § 709 Abs. 3 Satz 3 BGB) und legt die Feststellung wie abgegeben
 * am Vermerk ab. Spätere Änderungen sperrt nichts; die Seite nennt die Abweichung, das Archiv behält den abgegebenen Stand.
 */
const actor = "test-user";
const HEUTE = "2026-01-15";
const text = (bytes: Uint8Array | undefined) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);

describe.skipIf(!testDatabaseUrl)("GbR: Feststellung mit dem Vermerk der Anlage EÜR (Postgres)", () => {
  let sql: postgres.Sql;
  let stammdaten: typeof import("../stammdaten/index.ts");
  let jahreserklaerung: typeof import("./index.ts");
  let buchhaltung: typeof import("../buchhaltung/index.ts");
  let archiv: typeof import("../archiv/index.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    stammdaten = await import("../stammdaten/index.ts");
    jahreserklaerung = await import("./index.ts");
    buchhaltung = await import("../buchhaltung/index.ts");
    archiv = await import("../archiv/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate annual_submissions, year_closings, journal_entries, gbr_partners, gbr_shares, company cascade`;
  });

  /** GbR mit zwei Gesellschaftern und einem Erlös von 119,00 €: Gewinn laut EÜR 11.900 Cent (wie gbr.test.ts) */
  async function gbrMitGewinn(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await sql`insert into company (id, name, strasse, plz, ort, steuernummer, bundesland, rechtsform, kontenrahmen, versteuerung)
      values (1, 'Testgesellschaft GbR', 'Musterstraße 1', '93047', 'Regensburg', '198/113/10010', 'BY', 'gbr', ${kontenrahmen}, ${versteuerung})`;
    await stammdaten.saveGbrPartner(actor, { number: 1, name: "Testperson A" });
    await stammdaten.saveGbrPartner(actor, { number: 2, name: "Testperson B" });
    const [privat, erloes] = kontenrahmen === "SKR03" ? ["1800", "8400"] : ["2100", "4400"];
    await buchhaltung.createManualEntry(
      actor,
      {
        date: "2025-09-04",
        description: "Testerlös für die GbR",
        lines: [
          { account: privat, debit: 11_900, credit: 0 },
          { account: erloes, debit: 0, credit: 11_900, taxCode: "USt19" },
        ],
      },
      HEUTE,
    );
  }

  const euerVermerken = () =>
    jahreserklaerung.vermerkeJahresabgabe(
      actor,
      "euer",
      2025,
      { filedOn: "2026-01-10", transferTicket: "EUER12345678", amount: 11_900, note: "In Mein ELSTER für die GbR abgegeben." },
      HEUTE,
    );

  const schluessel = () => sql`select partner_number::int as nummer, weight::int as gewicht from gbr_shares where year = 2025 order by partner_number`;
  const abgelegt = async () => {
    const [row] = await sql`select figures -> 'feststellung' as feststellung from annual_submissions where form = 'euer' and kind = 'vermerk'`;
    return row?.feststellung as { gewinn: number; gewichtSumme: number; rows: { number: number; gewicht: number | null; gewinnanteil: number | null }[] };
  };

  it("schreibt ohne gespeicherten Schlüssel gleiche Teile fest (SKR03, Ist)", async () => {
    await gbrMitGewinn("SKR03", "ist");
    await euerVermerken();
    expect(await schluessel()).toEqual([
      { nummer: 1, gewicht: 1 },
      { nummer: 2, gewicht: 1 },
    ]);
    expect(await abgelegt()).toMatchObject({
      gewinn: 11_900,
      gewichtSumme: 2,
      rows: [
        { number: 1, gewicht: 1, gewinnanteil: 5_950 },
        { number: 2, gewicht: 1, gewinnanteil: 5_950 },
      ],
    });
  });

  it("behält einen gespeicherten Schlüssel und legt die Feststellung damit ab (SKR04, Soll)", async () => {
    await gbrMitGewinn("SKR04", "soll");
    await stammdaten.saveGbrShares(actor, 2025, [
      { partnerNumber: 1, weight: 1 },
      { partnerNumber: 2, weight: 2 },
    ]);
    await euerVermerken();
    expect(await schluessel()).toEqual([
      { nummer: 1, gewicht: 1 },
      { nummer: 2, gewicht: 2 },
    ]);
    expect(await abgelegt()).toMatchObject({
      gewichtSumme: 3,
      rows: [
        { number: 1, gewicht: 1, gewinnanteil: 3_967 },
        { number: 2, gewicht: 2, gewinnanteil: 7_933 },
      ],
    });
    expect((await jahreserklaerung.gbrFeststellung(2025, 11_900)).abweichungen).toEqual([]);
  });

  it("ein nach dem Vermerk erfasster Gesellschafter ändert die Feststellung nicht", async () => {
    await gbrMitGewinn("SKR03", "ist");
    await euerVermerken();
    await stammdaten.saveGbrPartner(actor, { number: 3, name: "Testperson C" });
    const feststellung = await jahreserklaerung.gbrFeststellung(2025, 11_900);
    expect(feststellung.rows.map((row) => [row.number, row.gewicht, row.gewinnanteil])).toEqual([
      [1, 1, 5_950],
      [2, 1, 5_950],
      [3, null, null],
    ]);
    expect(feststellung.abgegeben).toEqual({ filedOn: "2026-01-10" });
    expect(feststellung.abweichungen).toEqual([]);
    // Ein umbenannter Gesellschafter mit Anteil steht dagegen als Abweichung da
    await stammdaten.saveGbrPartner(actor, { number: 2, name: "Testperson B, geb. Muster", umbenennen: true });
    expect((await jahreserklaerung.gbrFeststellung(2025, 11_900)).abweichungen).toEqual([
      "2 · Testperson B, geb. Muster: Name Testperson B, geb. Muster statt Testperson B",
    ]);
  });

  it("nimmt einen geänderten Schlüssel nach dem Vermerk an, nennt die Abweichung und archiviert den abgegebenen Stand", async () => {
    await gbrMitGewinn("SKR03", "ist");
    await euerVermerken();
    await stammdaten.saveGbrShares(actor, 2025, [
      { partnerNumber: 1, weight: 3 },
      { partnerNumber: 2, weight: 1 },
    ]);
    const { abweichungen, rows } = await jahreserklaerung.gbrFeststellung(2025, 11_900);
    expect(rows.map((row) => row.gewinnanteil)).toEqual([8_925, 2_975]);
    expect(abweichungen).toEqual([
      "1 · Testperson A: Anteil 3/4 statt 1/2, Gewinnanteil 89,25\u00a0€ statt 59,50\u00a0€",
      "2 · Testperson B: Anteil 1/4 statt 1/2, Gewinnanteil 29,75\u00a0€ statt 59,50\u00a0€",
    ]);
    const chunks: Uint8Array[] = [];
    for await (const chunk of archiv.exportYear(2025, new Date("2026-01-15T10:00:00Z"))) chunks.push(chunk);
    const csv = text(unzipSync(Buffer.concat(chunks))["steuer/feststellung.csv"]);
    expect(csv).toContain("2025;1;Testperson A;1;2;59,50;");
    expect(csv).not.toContain("89,25");
  }, 60_000);

  const archivCsv = async () => {
    const chunks: Uint8Array[] = [];
    for await (const chunk of archiv.exportYear(2025, new Date("2026-01-15T10:00:00Z"))) chunks.push(chunk);
    const datei = unzipSync(Buffer.concat(chunks))["steuer/feststellung.csv"];
    return datei ? text(datei) : null;
  };

  // Abgegeben ist der Gewinn laut Protokoll; mit bestätigter Abweichung ist es nicht der in Haben gerechnete (TDD-Review Runde 2)
  it("legt bei bestätigter Abweichung die Feststellung mit dem Gewinn laut Protokoll ab (SKR04, Ist)", async () => {
    await gbrMitGewinn("SKR04", "ist");
    await jahreserklaerung.vermerkeJahresabgabe(
      actor,
      "euer",
      2025,
      {
        filedOn: "2026-01-10",
        transferTicket: "EUER12345678",
        amount: 12_000,
        abweichungBestaetigt: true,
        note: "In Mein ELSTER für die GbR abgegeben.",
      },
      HEUTE,
    );
    expect(await abgelegt()).toMatchObject({
      gewinn: 12_000,
      rows: [
        { number: 1, gewinnanteil: 6_000 },
        { number: 2, gewinnanteil: 6_000 },
      ],
    });
  });

  // Mit weniger als zwei Gesellschaftern beim Vermerk gibt es keine Feststellung, die als abgegeben gelten kann (TDD-Review Runde 2)
  it("archiviert die Feststellung, wenn beim Vermerk noch kein Schlüssel möglich war (SKR03, Soll)", async () => {
    await sql`insert into company (id, name, strasse, plz, ort, steuernummer, bundesland, rechtsform, kontenrahmen, versteuerung)
      values (1, 'Testgesellschaft GbR', 'Musterstraße 1', '93047', 'Regensburg', '198/113/10010', 'BY', 'gbr', 'SKR03', 'soll')`;
    await stammdaten.saveGbrPartner(actor, { number: 1, name: "Testperson A" });
    await buchhaltung.createManualEntry(
      actor,
      {
        date: "2025-09-04",
        description: "Testerlös für die GbR",
        lines: [
          { account: "1800", debit: 11_900, credit: 0 },
          { account: "8400", debit: 0, credit: 11_900, taxCode: "USt19" },
        ],
      },
      HEUTE,
    );
    await euerVermerken();
    await stammdaten.saveGbrPartner(actor, { number: 2, name: "Testperson B" });
    await stammdaten.saveGbrShares(actor, 2025, [
      { partnerNumber: 1, weight: 1 },
      { partnerNumber: 2, weight: 2 },
    ]);
    const feststellung = await jahreserklaerung.gbrFeststellung(2025, 11_900);
    expect(feststellung.abgegeben).toBeNull();
    expect(feststellung.abweichungen).toEqual([]);
    expect(await archivCsv()).toContain("2025;2;Testperson B;2;3;79,33;");
  }, 60_000);

  // Die Sperre in gleicheTeileFestschreiben: ein laufendes Speichern des Schlüssels wird abgewartet, nicht überschrieben
  it("wartet beim Vermerk auf ein laufendes Speichern des Schlüssels", async () => {
    await gbrMitGewinn("SKR03", "ist");
    let vermerk: Promise<unknown> | undefined;
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      await tx`select pg_advisory_xact_lock(hashtext('haben.gbr_shares'), 2025)`;
      await tx`insert into gbr_shares (year, partner_number, weight) values (2025, 1, 1), (2025, 2, 2)`;
      vermerk = euerVermerken();
      vermerk.catch(() => {});
      // Erst festschreiben, wenn der Vermerk in dieser Datenbank auf eine Sperre wartet
      for (let versuch = 0; ; versuch++) {
        const [wartend] = await tx`select count(*)::int as n from pg_locks l join pg_stat_activity a on a.pid = l.pid
          where not l.granted and a.datname = current_database()`;
        if (wartend?.n > 0) break;
        if (versuch === 200) throw new Error("Der Vermerk wartet nicht auf das Speichern des Schlüssels");
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    });
    await vermerk;
    expect(await schluessel()).toEqual([
      { nummer: 1, gewicht: 1 },
      { nummer: 2, gewicht: 2 },
    ]);
    expect((await abgelegt()).gewichtSumme).toBe(3);
  });

  // Vermerke von vor #639 tragen keine Feststellung
  it("zeigt bei einem Vermerk ohne abgelegte Feststellung den heutigen Stand ohne Abweichung", async () => {
    await gbrMitGewinn("SKR03", "soll");
    await sql.begin(async (tx) => {
      await tx`select set_config('haben.actor', ${actor}, true)`;
      await tx`insert into annual_submissions (form, year, kind, ok, code, message, transfer_ticket, filed_on, note, figures, request_xml, response_xml, server_response_xml)
        values ('euer', 2025, 'vermerk', true, 0, 'Außerhalb von Haben abgegeben', 'EUER12345678', '2026-01-10', 'Vor dem Update vermerkt.', ${JSON.stringify({ amount: 11_900 })}::jsonb, '', '', '')`;
    });
    await stammdaten.saveGbrShares(actor, 2025, [
      { partnerNumber: 1, weight: 1 },
      { partnerNumber: 2, weight: 2 },
    ]);
    const feststellung = await jahreserklaerung.gbrFeststellung(2025, 11_900);
    expect(feststellung.abgegeben).toBeNull();
    expect(feststellung.abweichungen).toEqual([]);
    expect(feststellung.rows.map((row) => row.gewinnanteil)).toEqual([3_967, 7_933]);
    expect(await archivCsv()).toContain("2025;2;Testperson B;2;3;79,33;");
  }, 60_000);
});
