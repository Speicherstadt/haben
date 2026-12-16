import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json, sevdeskFakeFetch } from "./test-sevdesk-api.ts";

// #472: Positionen im Massenabruf statt je Beleg; inhaltlich gleich, ein fehlender Beleg kommt einzeln
describe.skipIf(!testDatabaseUrl)("sevDesk-Positionen im Massenabruf (Postgres)", () => {
  const TOKEN = "0123456789abcdef0123456789abcdef";
  let sql: postgres.Sql;
  let sevdesk: typeof import("./sevdesk.ts");
  const calls: string[] = [];
  const rechnung = (n: number) => ({
    id: String(9000 + n),
    objectName: "Invoice",
    invoiceNumber: `RE-${n}`,
    invoiceDate: "2025-03-01T00:00:00+01:00",
    status: "200",
    invoiceType: "RE",
    currency: "EUR",
    sumNet: "100",
    sumTax: "19",
    sumGross: "119",
    taxType: "default",
  });
  const position = (n: number) => ({
    id: String(5000 + n),
    objectName: "InvoicePos",
    invoice: { id: String(9000 + n), objectName: "Invoice" },
    taxRate: "19",
    sumNet: "100",
    sumTax: "19",
    sumGross: "119",
  });
  // Zwölf Rechnungen; der Massenabruf kennt die zwölfte nicht, etwa weil sie danach angelegt wurde
  // Rechnung 5 hat zwei Positionen; der Massenabruf liefert nur eine, etwa weil zwischen zwei Seiten eine Position
  // eines anderen Belegs gelöscht wurde: Die Summe passt nicht, die Rechnung kommt einzeln
  const rechnungen = Array.from({ length: 12 }, (_, i) => (i === 4 ? { ...rechnung(5), sumNet: "200", sumTax: "38", sumGross: "238" } : rechnung(i + 1)));
  const zweite = { ...position(5), id: "5900" };
  // Scheitert der Massenabruf (etwa ein 500 auf einer Seite), antworten die Abrufe je Beleg weiter
  let massenabrufScheitert = false;

  beforeAll(async () => {
    sql = await setupTestDb();
    sevdesk = await import("./sevdesk.ts");
    const importPkg = await import("@haben/import");
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
      'DE123456789', 'BY', 'DE89370400440532013000', 'ist', 'SKR03')`;
    sevdesk.setSevdeskClientFactory(
      (o) =>
        new importPkg.SevdeskClient({
          ...o,
          minIntervalMs: 0,
          maxRetries: 0,
          sleep: async () => {},
          fetch: sevdeskFakeFetch(({ path, list }) => {
            calls.push(path);
            if (path === "/Invoice") return list(rechnungen);
            if (path === "/InvoicePos" && massenabrufScheitert) return json({ error: { message: "Serverfehler" } }, 500);
            if (path === "/InvoicePos") return list(Array.from({ length: 11 }, (_, i) => position(i + 1)));
            const einzeln = /^\/Invoice\/(\d+)\/getPositions$/.exec(path);
            if (einzeln) return list(einzeln[1] === "9005" ? [position(5), zweite] : [position(Number(einzeln[1]) - 9000)]);
          }),
        }),
    );
    await sevdesk.saveSevdeskKey("test-user", TOKEN);
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("holt die Positionen vieler Rechnungen in einem Abruf und eine fehlende einzeln", async () => {
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect(calls.filter((c) => c === "/InvoicePos")).toHaveLength(1);
    expect(calls.filter((c) => c.endsWith("/getPositions"))).toEqual(["/Invoice/9005/getPositions", "/Invoice/9012/getPositions"]);
    const rows = await sql<{ lexoffice_id: string; raw: { positions: { id: string }[] } }[]>`
      select lexoffice_id, raw from lexoffice_vouchers where source = 'sevdesk' order by lexoffice_id`;
    expect(rows).toHaveLength(12);
    for (const r of rows.filter((r) => r.lexoffice_id !== "invoice/9005"))
      expect(r.raw.positions.map((p) => p.id)).toEqual([String(5000 + Number(r.lexoffice_id.split("/")[1]) - 9000)]);
    expect(rows.find((r) => r.lexoffice_id === "invoice/9005")!.raw.positions.map((p) => p.id)).toEqual(["5005", "5900"]);
  });

  it("fragt bei wenigen neuen Rechnungen je Rechnung, ohne Massenabruf", async () => {
    calls.length = 0;
    rechnungen.push(rechnung(13));
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect(calls).not.toContain("/InvoicePos");
    expect(calls).toContain("/Invoice/9013/getPositions");
  });

  it("übernimmt die Rechnungen je Beleg, wenn der Massenabruf scheitert, wie ohne Massenabruf", async () => {
    calls.length = 0;
    massenabrufScheitert = true;
    rechnungen.push(...Array.from({ length: 14 }, (_, i) => rechnung(i + 14)));
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect(calls).toContain("/InvoicePos");
    const rows = await sql<{ lexoffice_id: string; raw: { positions: { id: string }[] } }[]>`
      select lexoffice_id, raw from lexoffice_vouchers where source = 'sevdesk' and lexoffice_id >= 'invoice/9014' order by lexoffice_id`;
    expect(rows.map((r) => r.lexoffice_id)).toEqual(Array.from({ length: 14 }, (_, i) => `invoice/${9014 + i}`));
    for (const r of rows) expect(r.raw.positions.map((p) => p.id)).toEqual([String(5000 + Number(r.lexoffice_id.split("/")[1]) - 9000)]);
  });

  it("lädt nicht alle Positionen, wenn die neuen Rechnungen nur ein kleiner Teil des Bestands sind", async () => {
    calls.length = 0;
    massenabrufScheitert = false;
    rechnungen.push(...Array.from({ length: 10 }, (_, i) => rechnung(i + 40)));
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect(calls).not.toContain("/InvoicePos");
    expect(calls.filter((c) => c.endsWith("/getPositions"))).toHaveLength(10);
  });
});
