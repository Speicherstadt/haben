import { mapSevVoucher, type SevVoucher, type SevVoucherPos } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * #3629: Belege, die vor dem Trinkgeld als eigene Kategorie (#3637) archiviert wurden, tragen es im Netto des größten
 * Steuersatzes. Die Archivkopie bleibt; `effectiveTaxes` rechnet es zur Laufzeit als Teil mit 0 % heraus, wie mapSevVoucher
 * bei einem neuen Abruf. Aufbau wie beleg-trinkgeld.json, Beträge erfunden.
 */

const PDF = new TextEncoder().encode("%PDF-1.4\n% Bewirtung aus sevDesk\n%%EOF\n");
const ACTOR = "user-3629";
const BEWIRTUNG = { id: "44", skr03: "4650", skr04: "6640" };

type Position = [rate: string, net: string, tax: string];
type Head = { net: string; tax: string; gross: string; tip: string | number | null; creditDebit?: "C" | "D" };

const position = ([taxRate, sumNet, sumTax]: Position, i: number) =>
  ({
    id: String(600_001 + i),
    accountingType: { id: BEWIRTUNG.id, objectName: "AccountingType" },
    taxRate,
    sumNet,
    sumTax,
    sumGross: String(Number(sumNet) + Number(sumTax)),
  }) as unknown as SevVoucherPos;

const sevVoucher = (number: string, head: Head) =>
  ({
    id: number,
    description: number,
    voucherDate: "2025-05-14",
    status: "100",
    creditDebit: head.creditDebit ?? "C",
    voucherType: "VOU",
    supplierName: "Gasthaus Kai",
    sumNet: head.net,
    sumTax: head.tax,
    sumGross: head.gross,
    tip: head.tip,
  }) as unknown as SevVoucher;

const AUSGABE: [Head, Position[]] = [{ net: "100", tax: "19", gross: "124", tip: "5" }, [["19", "100", "19"]]];
const GUTSCHRIFT: [Head, Position[]] = [{ net: "-100", tax: "-19", gross: "-124", tip: "5" }, [["19", "-100", "-19"]]];

describe.skipIf(!testDatabaseUrl)("sevDesk: Trinkgeld in Belegen aus einem früheren Abruf (Postgres)", { timeout: 30_000 }, () => {
  let sql: postgres.Sql;
  let archiv: typeof import("./umzug-belege.ts") & typeof import("./umzug-abgleich.ts") & typeof import("./umzug-umsatzsteuer.ts");
  let legacy: typeof import("./legacy-open.ts");
  let storage: typeof import("../../storage.ts");
  let importId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    archiv = { ...(await import("./umzug-belege.ts")), ...(await import("./umzug-abgleich.ts")), ...(await import("./umzug-umsatzsteuer.ts")) };
    legacy = await import("./legacy-open.ts");
    storage = await import("../../storage.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function setup(kontenrahmen: "SKR03" | "SKR04" = "SKR03", versteuerung: "ist" | "soll" = "ist") {
    await leeren(sql)`truncate journal_lines, journal_entries, document_amounts, documents, sevdesk_accounting_types, legacy_voucher_payments,
      lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', ${kontenrahmen}, ${versteuerung}, 'einzelunternehmen')`;
    const [run] = await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{}'::jsonb, 'sevdesk') returning id`;
    importId = run!.id as string;
    await sql`insert into sevdesk_accounting_types (import_id, accounting_type_id, raw) values (${importId}, ${BEWIRTUNG.id}, ${JSON.stringify(BEWIRTUNG)}::jsonb)`;
  }

  /** Archiviert wie vor #3637 (`alt`: Trinkgeld nur in der Antwort) oder wie ein heutiger Abruf, offen und mit PDF */
  async function archive(number: string, [head, lines]: [Head, Position[]], stand: "alt" | "neu" = "alt") {
    const raw = sevVoucher(number, head);
    const positions = lines.map(position);
    const { voucher: v, payment } = mapSevVoucher(stand === "alt" ? { ...raw, tip: null } : raw, positions);
    const categories = v.categories.map((c) => ({ ...c, name: "" }));
    const [row] =
      await sql`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, number, date, due_date, status, contact_name, net, tax, gross,
        taxes, categories, payment, raw)
      values (${v.lexofficeId}, 'sevdesk', ${importId}, ${v.type}, ${v.direction}, ${v.number}, ${v.date}, ${v.date}, ${v.status}, ${v.contactName}, ${v.net}, ${v.tax},
        ${v.gross}, ${JSON.stringify(v.taxes)}::jsonb, ${JSON.stringify(categories)}::jsonb, ${JSON.stringify(payment)}::jsonb, ${JSON.stringify({ ...raw, positions })}::jsonb)
      returning id`;
    const id = row!.id as string;
    const sha = await storage.storeFile(PDF);
    await sql`insert into lexoffice_voucher_files (voucher_id, role, filename, mime_type, sha256, size)
      values (${id}, 'pdf', ${`${number}.pdf`}, 'application/pdf', ${sha}, ${PDF.byteLength})`;
    return id;
  }

  const taxesOf = async (id: string) => (await archiv.legacyVoucherDetail(id))!.voucher.taxes;

  describe.each([
    ["SKR03", "ist"],
    ["SKR03", "soll"],
    ["SKR04", "ist"],
    ["SKR04", "soll"],
  ] as const)("%s, %s", (kontenrahmen, versteuerung) => {
    it.each([
      ["Ausgabe", AUSGABE, 1],
      ["Gutschrift", GUTSCHRIFT, -1],
    ] as const)("%s mit Umsatzsteuer und Trinkgeld: steuerfreier Teil im Archiv, je Monat und am übernommenen Beleg", async (_art, beleg, sign) => {
      await setup(kontenrahmen, versteuerung);
      const id = await archive("B-1", beleg);
      const [before] = await sql`select taxes, categories, raw from lexoffice_vouchers where id = ${id}`;
      expect(before!.taxes).toEqual([{ rate: 1900, net: sign * 10_500, tax: sign * 1_900 }]);

      const expected = [
        { rate: 1900, net: sign * 10_000, tax: sign * 1_900 },
        { rate: 0, net: sign * 500, tax: 0 },
      ];
      expect(await taxesOf(id)).toEqual(expected);
      const month = await archiv.legacyVouchersForPeriod({ period: "2025-05", direction: "alle", search: "", withPayments: false, limit: 10 });
      expect(month.vouchers.map((v) => v.taxes)).toEqual([expected]);
      const year = (await archiv.reconciliation()).years.find((y) => y.year === 2025)!;
      expect(year.ausgaben).toMatchObject({ count: 1, net: sign * 10_500, tax: sign * 1_900, gross: sign * 12_400 });
      expect(year.vat).toMatchObject([{ month: "2025-05", kz66: sign * 1_900 }]);

      expect(await legacy.takeOverAll(ACTOR, "2025-12-31")).toEqual([{ number: "B-1" }]);
      const [doc] = await sql`select id, status, net, tax, gross from documents where lexoffice_voucher_id = ${id}`;
      expect(doc).toMatchObject({ status: "gebucht", net: sign * 10_500, tax: sign * 1_900, gross: sign * 12_400 });
      const rows = (table: string) => sql`select tax_rate, net, tax from ${sql(table)} where document_id = ${doc!.id} order by tax_rate desc`;
      const amounts = expected.map((t) => ({ tax_rate: t.rate, net: t.net, tax: t.tax }));
      expect([...(await rows("document_amounts"))]).toEqual(amounts);
      expect([...(await rows("document_splits"))]).toEqual(amounts);
      const categories = await sql`select distinct category from document_splits where document_id = ${doc!.id}`;
      expect([...categories]).toEqual([{ category: "bewirtung" }]);

      const [after] = await sql`select taxes, categories, raw from lexoffice_vouchers where id = ${id}`;
      expect(after).toEqual(before);
    });
  });

  // Erwartet von Hand gerechnet; der Abruf von heute muss dasselbe liefern
  it.each<[string, [Head, Position[]], [rate: number, net: number, tax: number][]]>([
    [
      "zwei Sätze, 7 % größer",
      [
        { net: "60", tax: "5.40", gross: "67.90", tip: "2.50" },
        [
          ["7", "50", "3.50"],
          ["19", "10", "1.90"],
        ],
      ],
      [
        [700, 5_000, 350],
        [1900, 1_000, 190],
        [0, 250, 0],
      ],
    ],
    [
      "schon eine Position mit 0 %",
      [
        { net: "110", tax: "19", gross: "132", tip: 3 },
        [
          ["0", "10", "0"],
          ["19", "100", "19"],
        ],
      ],
      [
        [0, 1_300, 0],
        [1900, 10_000, 1_900],
      ],
    ],
    ["nur 0 %", [{ net: "10", tax: "0", gross: "12", tip: "2" }, [["0", "10", "0"]]], [[0, 1_200, 0]]],
    [
      "Rundung zwischen Kopf und Positionen",
      [
        { net: "20.01", tax: "3.80", gross: "24.81", tip: "1" },
        [
          ["19", "10", "1.90"],
          ["19", "10", "1.89"],
        ],
      ],
      [
        [1900, 2_001, 380],
        [0, 100, 0],
      ],
    ],
    [
      "Trinkgeld größer als die Position, Rundung",
      [{ net: "1.01", tax: "0.19", gross: "6.20", tip: "5" }, [["19", "1", "0.20"]]],
      [
        [1900, 100, 19],
        [0, 501, 0],
      ],
    ],
    [
      "Rest beim Netto ändert, welcher Satz den Rest der Steuer bekommt",
      [
        { net: "19.99", tax: "2.59", gross: "23.58", tip: "1" },
        [
          ["19", "10", "1.90"],
          ["7", "10", "0.70"],
        ],
      ],
      [
        [1900, 999, 190],
        [700, 1_000, 69],
        [0, 100, 0],
      ],
    ],
    [
      "zwei gleich große Sätze, Rest bei Netto und Steuer",
      [
        { net: "19.99", tax: "2.61", gross: "23.60", tip: "1" },
        [
          ["7", "10", "0.70"],
          ["19", "10", "1.90"],
        ],
      ],
      [
        [700, 999, 70],
        [1900, 1_000, 191],
        [0, 100, 0],
      ],
    ],
    [
      "zwei gleich große Sätze, Rest beim ersten",
      [
        { net: "100.01", tax: "13", gross: "118.01", tip: "5" },
        [
          ["7", "50", "3.50"],
          ["19", "50", "9.50"],
        ],
      ],
      [
        [700, 5_001, 350],
        [1900, 5_000, 950],
        [0, 500, 0],
      ],
    ],
    [
      "Gutschrift mit zwei Sätzen, Rest beim Netto",
      [
        { net: "-120.01", tax: "-20.40", gross: "-145.41", tip: "5" },
        [
          ["19", "-100", "-19"],
          ["7", "-20", "-1.40"],
        ],
      ],
      [
        [1900, -10_001, -1_900],
        [700, -2_000, -140],
        [0, -500, 0],
      ],
    ],
    [
      "Gutschrift mit negativem Trinkgeld",
      [{ net: "-100", tax: "-19", gross: "-124", tip: "-5" }, [["19", "-100", "-19"]]],
      [
        [1900, -10_000, -1_900],
        [0, -500, 0],
      ],
    ],
    [
      "Komma im Betrag",
      [{ net: "100", tax: "19", gross: "123.50", tip: "4,5" }, [["19", "100", "19"]]],
      [
        [1900, 10_000, 1_900],
        [0, 450, 0],
      ],
    ],
  ])("teilt wie ein neuer Abruf: %s", async (_fall, beleg, expected) => {
    await setup();
    const taxes = expected.map(([rate, net, tax]) => ({ rate, net, tax }));
    expect(await taxesOf(await archive("B-2", beleg))).toEqual(taxes);
    expect(await taxesOf(await archive("B-3", beleg, "neu"))).toEqual(taxes);
  });

  it.each<[string, [Head, Position[]]]>([
    ["ohne Trinkgeld", [{ net: "100", tax: "19", gross: "119", tip: "0" }, [["19", "100", "19"]]]],
    ["leer", [{ net: "100", tax: "19", gross: "119", tip: null }, [["19", "100", "19"]]]],
    ["kein Betrag", [{ net: "100", tax: "19", gross: "119", tip: "<anon>" }, [["19", "100", "19"]]]],
    ["überlanger Betrag (bigint-Grenze)", [{ net: "100", tax: "19", gross: "119", tip: "9".repeat(310) }, [["19", "100", "19"]]]],
    // Trinkgeld an den Unternehmer ist Entgelt (Abschn. 10.1 Abs. 5 UStAE)
    ["Einnahme", [{ net: "100", tax: "19", gross: "124", tip: "5", creditDebit: "D" }, [["19", "100", "19"]]]],
    ["ohne Positionen", [{ net: "100", tax: "19", gross: "124", tip: "5" }, []]],
  ])("lässt die gespeicherte Aufteilung: %s", async (_fall, beleg) => {
    await setup();
    const id = await archive("B-4", beleg);
    const [{ taxes }] = (await sql`select taxes from lexoffice_vouchers where id = ${id}`) as unknown as [{ taxes: unknown }];
    expect(await taxesOf(id)).toEqual(taxes);
  });

  it("lässt die gespeicherte Aufteilung, wenn Kategorien und Positionen nicht zusammenpassen", async () => {
    await setup();
    const id = await archive("B-5", AUSGABE);
    const [other] =
      await sql`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, number, date, status, net, tax, gross, taxes, categories, payment, raw)
      select 'voucher/B-6', source, import_id, type, direction, 'B-6', date, status, net, tax, gross, taxes, '[]'::jsonb, payment, raw from lexoffice_vouchers where id = ${id}
      returning id`;
    expect(await taxesOf(other!.id as string)).toEqual([{ rate: 1900, net: 10_500, tax: 1_900 }]);
  });
});
