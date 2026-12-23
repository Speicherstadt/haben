import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * #3629: Eigene Kategorien aus sevDesk (Buchhaltungsversion 1.0) haben im Kontostamm weder `skr03` noch `skr04`, nur die
 * Nummer unter `accountingSystemNumber` mit dem Kontenrahmen des sevDesk-Kontos in `accountingSystem` (1 SKR03, 2 SKR04;
 * Aufbau wie in test-fixtures/sevdesk/buchhaltung-1.0/accounting-type-eigene.json). Darlehen, Einkommensteuer und
 * Umsatzsteuer früherer Jahre zählen damit im Abgleich neutral, nicht abziehbare Zinsen zu Steuern sind keine
 * Betriebsausgabe. Dazu Trinkgeld als eigene Kategorie mit 0 % auf dem Konto der Hauptposition (mapSevVoucher).
 * Kennungen und Beträge erfunden, Nummern wie im Echtkonto.
 */

/** Eigene Konten: id → Nummer in SKR03, in SKR04 */
const EIGENE: Record<string, [string, string]> = {
  darlehen: ["1705", "3560"],
  est: ["1810", "2150"],
  ustFrueher: ["1791", "3845"],
  zinsen233a: ["2105", "7308"],
  verspaetung: ["4396", "6436"],
  tanken: ["4530", "6530"],
  bewirtung: ["4650", "6640"],
  bewirtungNicht: ["4654", "6644"],
};

describe.skipIf(!testDatabaseUrl)("Eigene Konten aus sevDesk mit accountingSystemNumber (Postgres)", () => {
  let sql: postgres.Sql;
  let lexoffice: typeof import("./umzug-abgleich.ts") & typeof import("./umzug-belege.ts");
  let legacy: typeof import("./legacy-open.ts");
  let importId: string;

  beforeAll(async () => {
    sql = await setupTestDb();
    lexoffice = { ...(await import("./umzug-abgleich.ts")), ...(await import("./umzug-belege.ts")) };
    legacy = await import("./legacy-open.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  /** Kontostamm wie gespeichert; `system` ist `accountingSystem` des sevDesk-Kontos (1 SKR03, 2 SKR04, 3 SKRAT) */
  async function setup(system: "1" | "2" | "3") {
    await leeren(
      sql,
    )`truncate sevdesk_accounting_types, legacy_voucher_payments, lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, kontenrahmen, versteuerung, rechtsform)
      values (1, 'Nordlicht', 'Hafenallee 3', '28217', 'Bremen', 'rechnung@example.com', '60/145/12345', 'HB', 'SKR03', 'ist', 'einzelunternehmen')`;
    const [run] = await sql`insert into lexoffice_imports (status, progress, source) values ('fertig', '{}'::jsonb, 'sevdesk') returning id`;
    importId = run!.id as string;
    const answer = (raw: Record<string, unknown>) =>
      sql`insert into sevdesk_accounting_types (import_id, accounting_type_id, raw) values (${importId}, ${String(raw.id)}, ${JSON.stringify(raw)}::jsonb)`;
    for (const [id, [skr03, skr04]] of Object.entries(EIGENE)) {
      const konto = { id, objectName: "AccountingType", name: `Eigenes Konto ${id}`, skr03: null, skr04: null };
      // Abruf vor dem embed: nur der Verweis; er zählt neben dem späteren nicht
      await answer({ ...konto, accountingSystemNumber: { id: `asn-${id}`, objectName: "AccountingSystemNumber" } });
      const number = system === "2" ? skr04 : skr03;
      await answer({
        ...konto,
        accountingSystemNumber: {
          id: `asn-${id}`,
          objectName: "AccountingSystemNumber",
          number,
          accountingSystem: { id: system, objectName: "AccountingSystem" },
        },
      });
    }
  }

  /** Beleg wie vom Abruf gespeichert: Positionen mit Konto, Kategorien ohne Namen; `tip` hängt die Kategorie des Trinkgelds an */
  async function voucher(values: {
    number: string;
    account: string;
    net: number;
    tax?: number;
    direction?: "einnahme" | "ausgabe";
    open?: boolean;
    tip?: number;
    /** Zweite Position ohne Umsatzsteuer auf einem anderen Konto */
    second?: { account: string; net: number };
    /** Buchhaltungsversion 2.0: Nummern nach SKR03 und SKR04 in der Position statt im Kontostamm */
    datev?: [string, string];
  }) {
    const tax = values.tax ?? 0;
    const rate = tax === 0 ? 0 : 1900;
    const categories = [{ categoryId: values.account, name: "", rate, net: values.net, tax }];
    if (values.tip) categories.push({ categoryId: values.account, name: "", rate: 0, net: values.tip, tax: 0 });
    if (values.second) categories.push({ categoryId: values.second.account, name: "", rate: 0, net: values.second.net, tax: 0 });
    const untaxed = (values.tip ?? 0) + (values.second?.net ?? 0);
    const net = values.net + untaxed;
    const taxes = untaxed
      ? [
          { rate, net: values.net, tax },
          { rate: 0, net: untaxed, tax: 0 },
        ]
      : [{ rate, net, tax }];
    const payment = values.open
      ? { status: "open", openAmount: net + tax, paidDate: null, items: [] }
      : {
          status: "balanced",
          openAmount: 0,
          paidDate: "2025-03-10",
          items: [{ type: "partPaymentFinancialTransaction", date: "2025-03-10", amount: net + tax }],
          history: "sevdesk",
        };
    const raw = {
      id: values.number,
      creditDebit: values.direction === "einnahme" ? "D" : "C",
      tip: values.tip ? String(values.tip / 100) : "0",
      positions: [values.account, ...(values.second ? [values.second.account] : [])].map((id, i) => ({
        id: `${values.number}-${i + 1}`,
        ...(values.datev
          ? { accountDatev: { id, objectName: "AccountDatev", number03: values.datev[0], number: values.datev[1] } }
          : { accountingType: { id, objectName: "AccountingType" } }),
      })),
    };
    const [row] =
      await sql`insert into lexoffice_vouchers (lexoffice_id, source, import_id, type, direction, number, date, due_date, status, contact_name, net, tax, gross,
        taxes, categories, payment, raw)
      values (${`voucher/${values.number}`}, 'sevdesk', ${importId}, 'purchaseinvoice', ${values.direction ?? "ausgabe"}, ${values.number}, '2025-03-10', '2025-03-10',
        ${values.open ? "open" : "paid"}, 'Gegenseite', ${net}, ${tax}, ${net + tax}, ${JSON.stringify(taxes)}::jsonb, ${JSON.stringify(categories)}::jsonb,
        ${JSON.stringify(payment)}::jsonb, ${JSON.stringify(raw)}::jsonb)
      returning id`;
    return row!.id as string;
  }

  async function vouchers() {
    await voucher({ number: "E-1", account: "darlehen", net: 1_400_000, direction: "einnahme" });
    await voucher({ number: "E-2", account: "est", net: 250_000 });
    await voucher({ number: "E-3", account: "ustFrueher", net: 90_000 });
    await voucher({ number: "E-4", account: "zinsen233a", net: 12_000 });
    await voucher({ number: "E-5", account: "verspaetung", net: 5_000 });
  }

  const year = async () => (await lexoffice.reconciliation()).years.find((y) => y.year === 2025)!;
  const neutralOf = (y: Awaited<ReturnType<typeof year>>) => y.neutral.map((n) => [n.kind, n.count, n.zufluss, n.abfluss]);

  it.each(["1", "2"] as const)(
    "sevDesk-Konto mit accountingSystem %s (SKR03, SKR04): Darlehen, Einkommensteuer und Umsatzsteuer früherer Jahre zählen neutral, nicht abziehbare Zinsen wie die Gewerbesteuer",
    async (system) => {
      await setup(system);
      await vouchers();
      const y = await year();
      expect(y.einnahmen.count).toBe(0);
      // Im Einzelunternehmen zählen nicht abziehbare Nebenleistungen wie die Gewerbesteuer als Ausgabe der alten Bücher (EÜR
      // mit Hinzurechnung); als offener Posten übernimmt Haben sie nicht (Test unten)
      expect(y.ausgaben).toMatchObject({ count: 2, net: 17_000 });
      expect(neutralOf(y)).toEqual([
        ["privat", 1, 0, 250_000],
        ["kapital", 1, 1_400_000, 0],
        ["umsatzsteuer", 1, 0, 90_000],
      ]);
      const names = async (number: string) => {
        const [{ id }] = (await sql`select id from lexoffice_vouchers where number = ${number}`) as unknown as [{ id: string }];
        return (await lexoffice.legacyVoucherDetail(id))!.voucher.categories.map((c) => c.name);
      };
      expect(await names("E-1")).toEqual(["Darlehen"]);
      expect(await names("E-4")).toEqual(["Zinsaufwendungen § 233a AO nicht abzugsfähig"]);
      expect(await names("E-5")).toEqual(["Steuerlich abzugsfähige Verspätungszuschläge und Zwangsgelder"]);
    },
  );

  it("in einem Kontenrahmen, den Haben nicht kennt (SKRAT), bleiben eigene Konten nicht erkannt", async () => {
    await setup("3");
    await vouchers();
    const y = await year();
    expect(y.einnahmen.count).toBe(1);
    expect(y.neutral).toEqual([]);
  });

  it("übernimmt eine offene Tilgung auf ein eigenes Darlehenskonto nicht als Ausgabe", async () => {
    await setup("1");
    await voucher({ number: "E-6", account: "darlehen", net: 50_000, open: true });
    await voucher({ number: "E-7", account: "zinsen233a", net: 3_000, open: true });
    const items = await legacy.openLegacyItems("2025-12-31");
    expect(items.find((i) => i.number === "E-6")?.blocker).toBe("Darlehen – kein offener Posten; die Zahlung im Bankabgleich als „Darlehen“ zuordnen");
    expect(items.find((i) => i.number === "E-7")?.blocker).toMatch(/^Gewerbesteuer oder nicht abziehbare Nebenleistung zu Steuern – keine Betriebsausgabe/);
  });

  it.each(["1", "2"] as const)(
    "sevDesk-Konto mit accountingSystem %s: sperrt einen offenen Beleg ganz auf nicht abzugsfähiger Bewirtung, nicht die Aufteilung 70 zu 30",
    async (system) => {
      await setup(system);
      await voucher({ number: "E-10", account: "bewirtungNicht", net: 10_000, open: true });
      await voucher({ number: "E-11", account: "bewirtungNicht", net: 10_000, tax: 1_900, tip: 500, open: true });
      await voucher({ number: "E-12", account: "bewirtung", net: 7_000, tax: 1_900, second: { account: "bewirtungNicht", net: 3_000 }, open: true });
      const items = await legacy.openLegacyItems("2025-12-31");
      const blocker = (number: string) => items.find((i) => i.number === number)?.blocker;
      expect(blocker("E-10")).toMatch(/^Ganz nicht abzugsfähige Bewirtung/);
      expect(blocker("E-11")).toMatch(/^Ganz nicht abzugsfähige Bewirtung/);
      // Übernehmbar bis auf die Datei, die dieser Test nicht anlegt: Haben teilt die ganze Bewirtung selbst in 70 und 30 %
      expect(blocker("E-12")).toBe("keine Datei aus sevDesk");
    },
  );

  it("Buchhaltungsversion 2.0: sperrt ebenso nach den Nummern in der Position", async () => {
    await setup("1");
    await voucher({ number: "E-13", account: "d1", net: 10_000, datev: ["4654", "6644"], open: true });
    await voucher({ number: "E-14", account: "d2", net: 10_000, datev: ["4650", "6640"], open: true });
    const items = await legacy.openLegacyItems("2025-12-31");
    expect(items.find((i) => i.number === "E-13")?.blocker).toMatch(/^Ganz nicht abzugsfähige Bewirtung/);
    expect(items.find((i) => i.number === "E-14")?.blocker).toBe("keine Datei aus sevDesk");
  });

  it("GmbH: sperrt nicht abzugsfähige Bewirtung nicht, die Übernahme bucht dort nur Saldenvortrag an Verbindlichkeiten", async () => {
    await setup("1");
    await sql`update company set rechtsform = 'gmbh'`;
    await voucher({ number: "E-15", account: "bewirtungNicht", net: 10_000, open: true });
    expect((await legacy.openLegacyItems("2025-12-31")).find((i) => i.number === "E-15")?.blocker).toBe("keine Datei aus sevDesk");
  });

  it.each([
    [2026, /^keine Datei aus sevDesk$/],
    [2027, /^Ganz nicht abzugsfähige Bewirtung/],
  ])("Einzelunternehmen mit Bilanz ab %s: für die Sperre zählt der Tag nach dem Stichtag", async (jahr, grund) => {
    await setup("1");
    // Der Bilanzbeginn entsteht sonst nur mit festgeschriebener Eröffnung
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update company set bilanz_ab_jahr = ${jahr}, bilanz_einstieg = 'wechsel'`;
    });
    await voucher({ number: "E-16", account: "bewirtungNicht", net: 10_000, open: true });
    expect((await legacy.openLegacyItems("2025-12-31")).find((i) => i.number === "E-16")?.blocker).toMatch(grund);
  });

  it("eine Position ohne Betrag hebt die Sperre nicht auf", async () => {
    await setup("1");
    await voucher({ number: "E-19", account: "bewirtungNicht", net: 10_000, second: { account: "bewirtung", net: 0 }, open: true });
    expect((await legacy.openLegacyItems("2025-12-31")).find((i) => i.number === "E-19")?.blocker).toMatch(/^Ganz nicht abzugsfähige Bewirtung/);
  });

  it("umnummeriertes Konto: zeigt die Bewirtung als unklar, neben klar abziehbarer bleibt der Beleg übernehmbar", async () => {
    await setup("1");
    const frueher = { id: "bewirtungNicht", objectName: "AccountingType", name: "Eigenes Konto", skr03: "4650", skr04: null };
    await sql`insert into sevdesk_accounting_types (import_id, accounting_type_id, raw) values (${importId}, ${frueher.id}, ${JSON.stringify(frueher)}::jsonb)`;
    await voucher({ number: "E-17", account: "bewirtungNicht", net: 10_000, open: true });
    await voucher({ number: "E-18", account: "bewirtung", net: 7_000, second: { account: "bewirtungNicht", net: 3_000 }, open: true });
    const items = await legacy.openLegacyItems("2025-12-31");
    expect(items.find((i) => i.number === "E-17")?.blocker).toMatch(/^Bewirtung unklar/);
    expect(items.find((i) => i.number === "E-18")?.blocker).toBe("keine Datei aus sevDesk");
  });

  it("Positionen teils ganz nicht abziehbar, teils unklar: der Grund ist „Bewirtung unklar“", async () => {
    await setup("1");
    for (const skr03 of ["4650", "4654"]) {
      const raw = { id: "umnummeriert", objectName: "AccountingType", name: "Eigenes Konto", skr03, skr04: null };
      await sql`insert into sevdesk_accounting_types (import_id, accounting_type_id, raw) values (${importId}, ${raw.id}, ${JSON.stringify(raw)}::jsonb)`;
    }
    await voucher({ number: "E-20", account: "bewirtungNicht", net: 10_000, second: { account: "umnummeriert", net: 3_000 }, open: true });
    expect((await legacy.openLegacyItems("2025-12-31")).find((i) => i.number === "E-20")?.blocker).toMatch(/^Bewirtung unklar/);
  });

  it("Trinkgeld: bekommt Namen und Kontoart der Hauptposition, im Abgleich mit dem ganzen Betrag", async () => {
    await setup("2");
    const id = await voucher({ number: "E-8", account: "tanken", net: 5_000, tax: 950, tip: 300 });
    expect((await lexoffice.legacyVoucherDetail(id))!.voucher.categories.map((c) => [c.name, c.rate, c.net])).toEqual([
      ["Kfz: Laden, Tanken, Wartung", 1900, 5_000],
      ["Kfz: Laden, Tanken, Wartung", 0, 300],
    ]);
    // Trinkgeld auf einem Darlehenskonto bleibt neutral wie die Position
    await voucher({ number: "E-9", account: "darlehen", net: 10_000, tip: 100 });
    const y = await year();
    expect(y.ausgaben).toMatchObject({ count: 1, net: 5_300, tax: 950 });
    expect(neutralOf(y)).toEqual([["kapital", 1, 0, 10_100]]);
  });
});
