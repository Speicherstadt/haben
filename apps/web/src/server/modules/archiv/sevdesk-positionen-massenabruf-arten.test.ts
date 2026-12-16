import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { json, sevdeskFakeFetch } from "./test-sevdesk-api.ts";

// #472: Jede Belegart nimmt die Positionen aus ihrem eigenen Massenabruf. Die Kennungen der Belege sind je Art gleich
// (sevDesk zählt je Tabelle), eine Verwechslung der Abrufe fiele also nicht auf den Abruf je Beleg zurück.
describe.skipIf(!testDatabaseUrl)("sevDesk-Positionen im Massenabruf je Belegart (Postgres)", () => {
  const TOKEN = "0123456789abcdef0123456789abcdef";
  let sql: postgres.Sql;
  let sevdesk: typeof import("./sevdesk.ts");
  const calls: string[] = [];
  let auftragPdfsAktiv = false;
  const ids = Array.from({ length: 10 }, (_, i) => String(700 + i));
  const betrag = { sumNet: "100", sumTax: "19", sumGross: "119" };
  const rechnungen = ids.map((id) => ({
    id,
    objectName: "Invoice",
    invoiceNumber: `RE-${id}`,
    invoiceDate: "2025-03-01T00:00:00+01:00",
    status: "200",
    invoiceType: "RE",
    currency: "EUR",
    taxType: "default",
    ...betrag,
  }));
  const gutschriften = ids.map((id) => ({
    id,
    objectName: "CreditNote",
    creditNoteNumber: `GS-${id}`,
    creditNoteDate: "2025-03-01T00:00:00+01:00",
    status: "200",
    currency: "EUR",
    taxType: "default",
    ...betrag,
  }));
  const belege = ids.map((id) => ({
    id,
    objectName: "Voucher",
    description: `B-${id}`,
    voucherDate: "2025-03-01T00:00:00+01:00",
    status: "100",
    voucherType: "VOU",
    creditDebit: "C",
    taxType: "default",
    currency: "EUR",
    ...betrag,
  }));
  const auftrag = (id: string) => ({
    id,
    objectName: "Order",
    orderNumber: `AN-${id}`,
    orderDate: "2025-03-01",
    orderType: "AN",
    status: "200",
    address: "Kunde",
    currency: "EUR",
    ...betrag,
  });
  const auftraege = ids.map(auftrag);
  // Massenabruf: eine Position je Beleg, Kennung mit der Art; je Beleg käme eine andere Position
  const pos = (art: string, feld: string, objectName: string) =>
    ids.map((id) => ({ id: `${art}-${id}`, objectName: `${objectName}Pos`, [feld]: { id, objectName }, taxRate: "19", ...betrag }));

  beforeAll(async () => {
    sql = await setupTestDb();
    sevdesk = await import("./sevdesk.ts");
    const importPkg = await import("@haben/import");
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
      'DE123456789', 'BY', 'DE89370400440532013000', 'soll', 'SKR04')`;
    sevdesk.setSevdeskClientFactory(
      (o) =>
        new importPkg.SevdeskClient({
          ...o,
          minIntervalMs: 0,
          maxRetries: 0,
          sleep: async () => {},
          fetch: sevdeskFakeFetch(({ path, url, list }) => {
            calls.push(path);
            const gefiltert = [...url.searchParams.keys()].some((k) => k.endsWith("[id]"));
            const einzeln = [{ id: "einzeln", taxRate: "19", ...betrag }];
            if (path === "/Invoice") return list(rechnungen);
            if (path === "/CreditNote") return list(gutschriften);
            if (path === "/Voucher") return list(belege);
            if (path === "/Order") return list(auftraege);
            if (path === "/InvoicePos") return list(pos("rechnung", "invoice", "Invoice"));
            if (path === "/CreditNotePos") return list(gefiltert ? einzeln : pos("gutschrift", "creditNote", "CreditNote"));
            if (path === "/VoucherPos") return list(gefiltert ? einzeln : pos("beleg", "voucher", "Voucher"));
            if (path === "/OrderPos") return list(pos("auftrag", "order", "Order"));
            if (/^\/(Invoice|Order)\/\d+\/getPositions$/.test(path)) return list(einzeln);
            if (/^\/Order\/\d+\/getRelatedObjects$/.test(path)) return list([]);
            const einzelAuftrag = /^\/Order\/(\d+)$/.exec(path);
            if (auftragPdfsAktiv && einzelAuftrag) return json({ objects: auftraege.filter((a) => a.id === einzelAuftrag[1]) });
            const auftragPdf = /^\/Order\/(\d+)\/getPdf$/.exec(path);
            if (auftragPdfsAktiv && auftragPdf)
              return json({
                objects: {
                  filename: `AN-${auftragPdf[1]}.pdf`,
                  mimetype: "application/pdf",
                  base64Encoded: true,
                  content: Buffer.from(`%PDF-1.4\n${auftragPdf[1]}\n%%EOF`).toString("base64"),
                },
              });
          }),
        }),
    );
    await sevdesk.saveSevdeskKey("test-user", TOKEN);
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  it("nimmt für Rechnung, Gutschrift, Beleg und Auftrag die Positionen aus dem eigenen Massenabruf", async () => {
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    const run = await sevdesk.latestSevdeskImport();
    // Auftrags-PDFs beantwortet die Grundlage nicht; hier zählen nur die Belege selbst
    expect(run!.progress.failed.filter((f) => !f.message.startsWith("Dokument importiert, PDF fehlt"))).toEqual([]);
    const belegRows = await sql<{ lexoffice_id: string; raw: { positions: { id: string }[] } }[]>`
      select lexoffice_id, raw from lexoffice_vouchers where source = 'sevdesk'`;
    const auftragRows = await sql<{ external_id: string; raw: { positions: { id: string }[] } }[]>`select external_id, raw from legacy_order_documents`;
    const art = { invoice: "rechnung", creditnote: "gutschrift", voucher: "beleg" } as Record<string, string>;
    expect(belegRows).toHaveLength(30);
    for (const r of belegRows) {
      const [kind, id] = r.lexoffice_id.split("/");
      expect(r.raw.positions.map((p) => p.id)).toEqual([`${art[kind!]}-${id}`]);
    }
    expect(auftragRows).toHaveLength(10);
    for (const r of auftragRows) expect(r.raw.positions.map((p) => p.id)).toEqual([`auftrag-${r.external_id}`]);
  });

  it("lädt bei einem Folgelauf mit wenigen neuen Aufträgen keinen OrderPos-Massenabruf, holt fehlende Auftrags-PDFs aber weiter nach", async () => {
    calls.length = 0;
    auftragPdfsAktiv = true;
    auftraege.push(auftrag("710"));
    await sevdesk.startSevdeskImport("test-user", { wait: true });
    expect(calls).not.toContain("/OrderPos");
    expect(calls).toContain("/Order/710/getPositions");
    const auftragRows = await sql<{ external_id: string; raw: { positions: { id: string }[] } }[]>`
      select external_id, raw from legacy_order_documents order by external_id`;
    expect(auftragRows).toHaveLength(11);
    expect(auftragRows.find((r) => r.external_id === "710")!.raw.positions.map((p) => p.id)).toEqual(["einzeln"]);
    const [pdfCount] = await sql<{ n: number }[]>`select count(*)::int as n from legacy_order_files`;
    expect(pdfCount!.n).toBe(11);
  });
});
