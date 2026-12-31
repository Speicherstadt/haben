import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildGesellschafterbeschlussPdf } from "@haben/dokumente";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const heute = "2026-06-30";
const eingabe = {
  year: 2025,
  gesellschafter: "Erika Muster",
  ort: "Bremen",
  datum: "2026-06-26",
  fassungDatum: "2026-06-25",
  fassungBezeichnung: "Vollständiger Jahresabschluss",
  alleinigerGesellschafter: true as const,
  geprueft: true as const,
};

describe.skipIf(!testDatabaseUrl)("Unabhängige Gegenprobe zum Beschlussfix (Postgres)", () => {
  let sql: postgres.Sql;
  beforeAll(async () => {
    sql = await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await sql?.end();
  });

  it("sperrt reine Kontenumgliederungen und gibt die neue unterschriebene Fassung wieder frei", async () => {
    const mod = await import("./gesellschafterbeschluss.ts");
    const abschluss = await import("../jahresabschluss/index.ts");
    const manual = await import("../buchhaltung/manual.ts");
    const hinterlegung = await import("./hinterlegung.ts");
    const { saveRestlaufzeiten } = await import("./restlaufzeiten.ts");
    await leeren(sql)`truncate seals, audit_log, audit_chain, company, journal_entries, year_closings, shareholder_resolutions, corporate_tax_inputs cascade`;
    await sql`insert into company(id,name,strasse,plz,ort,sitz,registergericht,registernummer,rechtsform,kontenrahmen,versteuerung)
      values(1,'Nordlicht GmbH','Hafenstraße 1','28195','Bremen','Bremen','Amtsgericht Bremen','HRB 12345 HB','gmbh','SKR03','ist')`;
    await manual.createManualEntry(
      "test-user",
      {
        kind: "eroeffnung",
        date: "2024-01-01",
        description: "Eröffnung",
        lines: [
          { account: "1200", debit: 2250000, credit: 0 },
          { account: "0868", debit: 250000, credit: 0 },
          { account: "0800", debit: 0, credit: 2500000 },
        ],
      },
      heute,
    );
    for (const [date, betrag] of [
      ["2024-12-30", 70000],
      ["2025-12-30", 100000],
    ] as const) {
      await manual.createManualEntry(
        "test-user",
        {
          kind: "umbuchung",
          date,
          description: "Abschlusskosten",
          lines: [
            { account: "4900", debit: betrag, credit: 0 },
            { account: "0730", debit: 0, credit: betrag },
          ],
        },
        heute,
      );
    }
    await abschluss.closeYear("test-user", 2025, heute);
    const altId = await mod.erstelleBeschluss("test-user", eingabe, heute);
    const alt = (await mod.beschlussStand(2025)).vorlagen[0]!;
    const original = await abschluss.jahresabschluss(2025, heute);
    if (!original.kapitalgesellschaft) throw new Error("GmbH-Testaufbau fehlt");
    const unterschrift = {
      filename: "unterschrieben.pdf",
      bytes: await buildGesellschafterbeschlussPdf({ ...alt.snapshot, ort: "Unterschriebenes Testexemplar" }),
    };
    await mod.beschlussUnterschrift("test-user", { id: altId, unterschrieben: true }, unterschrift, heute);

    await manual.createManualEntry(
      "test-user",
      {
        kind: "umbuchung",
        date: "2024-12-31",
        description: "Geänderte Laufzeit des Gesellschafterdarlehens",
        lines: [
          { account: "0730", debit: 35000, credit: 0 },
          { account: "0740", debit: 0, credit: 35000 },
        ],
      },
      heute,
    );
    const aktuell = await abschluss.jahresabschluss(2025, heute);
    if (!aktuell.kapitalgesellschaft) throw new Error("GmbH-Testaufbau fehlt");
    expect(aktuell.status?.intact).toBe(true);
    expect(aktuell.report.bilanz).toEqual(original.report.bilanz);
    expect(aktuell.report.guv).toEqual(original.report.guv);
    expect(aktuell.report.konten).not.toEqual(original.report.konten);
    await expect(mod.beschlussUnterschrift("test-user", { id: altId, unterschrieben: true, note: "Neuer Scan" }, unterschrift, heute)).rejects.toThrow(
      /Vorlage.*Jahresabschluss/,
    );
    const angaben = { haftungsverhaeltnisse: "", organkredite: "", festgestelltAm: heute };
    await expect(hinterlegung.hinterlegungBilanzFuer(2025, angaben, heute)).rejects.toThrow(/Vorlage.*Jahresabschluss/);

    const neuId = await mod.erstelleBeschluss("test-user", { ...eingabe, datum: heute, fassungDatum: heute }, heute);
    const neu = (await mod.beschlussStand(2025)).vorlagen.find((v) => v.id === neuId)!;
    expect(neu.snapshot.abschlussZahlenPruefwert).not.toBe(alt.snapshot.abschlussZahlenPruefwert);
    await expect(hinterlegung.hinterlegungBilanzFuer(2025, angaben, heute)).rejects.toThrow(/Vorlage.*Jahresabschluss/);
    await mod.beschlussUnterschrift(
      "test-user",
      { id: neuId, unterschrieben: true },
      {
        filename: "neue-fassung.pdf",
        bytes: await buildGesellschafterbeschlussPdf({ ...neu.snapshot, ort: "Neue unterschriebene Fassung" }),
      },
      heute,
    );
    await saveRestlaufzeiten("test-user", 2025, {
      jahr: [{ account: "0730", ueber1Jahr: 0 }],
      vorjahr: [{ account: "0730", ueber1Jahr: 0 }],
    });
    expect((await hinterlegung.hinterlegungBilanzFuer(2025, angaben, heute)).feststellung).toBe(heute);
    expect(await hinterlegung.hinterlegungStand(2025, heute)).toMatchObject({ festgestelltAm: heute, maengel: [] });
  });
});
