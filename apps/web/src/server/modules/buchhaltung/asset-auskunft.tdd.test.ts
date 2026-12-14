import type postgres from "postgres";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { today } from "../../today.ts";

describe.skipIf(!testDatabaseUrl)(
  "TDD: Gebuchte Privatnutzung auf der Seite einer Anlage nach dem Wechsel zur Kleinunternehmerregelung (#3167, Postgres)",
  () => {
    let assets: typeof import("./assets.ts");
    let AssetForm: typeof import("../../../components/AssetForm.tsx").AssetForm;
    let sql: postgres.Sql;
    const actor = "test-user";

    beforeAll(async () => {
      sql = await setupTestDb();
      assets = await import("./assets.ts");
      ({ AssetForm } = await import("../../../components/AssetForm.tsx"));
    }, 30_000);

    afterAll(async () => {
      await sql?.end();
    });

    beforeEach(async () => {
      await leeren(sql)`truncate asset_depreciations, assets, allocations, bank_transactions, bank_imports, bank_accounts,
      journal_lines, journal_entries, document_amounts, documents, company cascade`;
      // Regelbesteuert beim Anlegen des Fahrzeugs: privateUse.vat bleibt true gespeichert (privateUseForYear in assets.ts)
      await sql`insert into company (id, name, versteuerung, kontenrahmen, bundesland) values (1, 'Testfirma', 'ist', 'SKR03', 'BY')`;
    });

    it("nennt keine Umsatzsteuer, die Haben im laufenden Monat nicht bucht (§ 19 Abs. 1 UStG)", async () => {
      const [year, month] = today().split("-").map(Number) as [number, number];
      const car = await assets.createAsset(actor, {
        name: "VW Passat",
        kind: "kfz",
        method: "linear",
        acquisitionDate: `${year - 2}-01-10`,
        cost: 3_600_000,
        usefulLifeMonths: 72,
        openingDate: `${year - 1}-01-01`,
        openingBookValue: 3_000_000,
        disposalDate: null,
        note: "",
        privateUse: { listPrice: 4_000_000, drive: "verbrenner", rate: 100, vat: true },
      });
      await assets.bookDepreciation(actor, year - 1, `${year - 1}-12-31`);
      // Wechsel zur Kleinunternehmerregelung; im laufenden Jahr ist noch nichts gebucht (auswertungen/settings-guard.ts)
      await sql`update company set kleinunternehmer = true`;
      // Die Voranmeldung des laufenden Monats hat keine Umsatzsteuer auf die Privatnutzung
      expect(await assets.privateUseForMonth(year, month)).toEqual([]);

      // Props wie auf der Seite einer Anlage (routes/_app/anlagen/$id.tsx)
      const detail = (await assets.getAsset(car.id))!;
      const { asset } = detail;
      const booked = detail.bookedYears.length > 0 || asset.openingEntryId !== null;
      expect(booked).toBe(true);
      const html = renderToStaticMarkup(
        createElement(AssetForm, {
          initial: {
            name: asset.name,
            kind: asset.kind,
            method: asset.method,
            acquisitionDate: asset.acquisitionDate,
            cost: asset.cost,
            usefulLifeMonths: asset.usefulLifeMonths,
            degressiveRate: asset.degressiveRate,
            linearFromYear: asset.linearFromYear,
            memoValue: asset.memoValue,
            openingDate: asset.openingDate ?? "",
            openingBookValue: asset.openingBookValue ?? 0,
            kost1Id: asset.kost1Id,
            disposalDate: asset.disposalDate,
            disposalWithdrawal: asset.disposalWithdrawal,
            privateUse: asset.privateUse,
            note: asset.note,
          },
          locked: booked,
          privateUseAvailable: true,
          elektroOffered: true,
          privateUseLocked: booked,
          kleinunternehmer: detail.kleinunternehmer,
          lifeEditable: !booked,
          switchEditable: false,
          showOpening: true,
          costCenters: [],
          costCenterLocked: booked,
          submitLabel: "Speichern",
          busy: false,
          onSubmit: () => {},
        }),
      );
      const abschnitt = html.match(/<section class="form-section" aria-labelledby="asset-private-use">(.*?)<\/section>/s)?.[1] ?? "";
      const text = abschnitt.replace(/<[^>]+>/g, "").replaceAll("\u00a0", " ");
      expect(text).toContain("Haben bucht daraus je Monat 400,00 € Entnahme, als Kleinunternehmer ohne Umsatzsteuer.");
      expect(text).not.toMatch(/[\d.,]+ € Umsatzsteuer/);
    }, 120_000);
  },
);
