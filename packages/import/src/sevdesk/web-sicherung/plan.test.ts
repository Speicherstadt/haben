import { describe, expect, it } from "vitest";
import { SevdeskClient } from "../client.ts";
import { aufzeichnenderFetch, speicherImArbeitsspeicher } from "./aufzeichnung.ts";
import { sevdeskSicherungsplan } from "./plan.ts";
import { wiedergabeFetch } from "./wiedergabe.ts";

/* #3629: Auftrags-PDFs im Skript nur unter denselben Sperren wie createOrderPdfImporter (geprüfte Version, Nachkontrolle) */

const ORIGIN = "https://my.sevdesk.de";
const BASE = `${ORIGIN}/api/v1`;
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const PDF = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");
const auftrag = (id: string, version = "1") => ({
  id,
  objectName: "Order",
  orderNumber: `AN-${id}`,
  orderDate: "2024-03-05T00:00:00+01:00",
  orderType: "AN",
  status: "200",
  version,
  currency: "EUR",
  sumNet: "100",
  sumGross: "119",
});

/** sevDesk mit zwei Angeboten; `aendert`: das PDF eines Auftrags ändert ihn (andere Version danach) */
function sevdesk(buchhaltung: string, aendert: string | null = null) {
  const pdfs: string[] = [];
  const geaendert = new Set<string>();
  const fetch = (async (u: string | URL) => {
    const url = new URL(String(u));
    const pfad = url.pathname.replace("/api/v1", "");
    const ersteSeite = (url.searchParams.get("offset") ?? "0") === "0";
    const liste = (a: unknown[]) => json({ objects: ersteSeite ? a : [], total: a.length });
    if (pfad === "/Tools/bookkeepingSystemVersion") return json({ objects: { version: buchhaltung } });
    if (pfad === "/Order") return liste([auftrag("1"), auftrag("2")]);
    const pdf = /^\/Order\/(\d+)\/getPdf$/.exec(pfad);
    if (pdf) {
      pdfs.push(pdf[1]!);
      if (pdf[1] === aendert) geaendert.add(pdf[1]!);
      return new Response(PDF, { headers: { "content-type": "application/pdf" } });
    }
    const einzeln = /^\/Order\/(\d+)$/.exec(pfad);
    if (einzeln) return json({ objects: [auftrag(einzeln[1]!, geaendert.has(einzeln[1]!) ? "2" : "1")] });
    return liste([]);
  }) as typeof globalThis.fetch;
  return { fetch, pdfs };
}

async function aufzeichnen(buchhaltung: string, aendert: string | null = null) {
  const konto = sevdesk(buchhaltung, aendert);
  const speicher = speicherImArbeitsspeicher();
  const { fetch } = aufzeichnenderFetch({ fetch: konto.fetch, speicher, origin: ORIGIN, baseUrl: BASE });
  const client = new SevdeskClient({ apiKey: "web-sitzung", baseUrl: BASE, fetch, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} });
  await sevdeskSicherungsplan(client, { stichtag: "2026-12-21" });
  return { pdfs: konto.pdfs, speicher };
}

describe("Sicherungsplan: Auftrags-PDFs", () => {
  it("holt in einer nicht geprüften Buchhaltungsversion kein Auftrags-PDF", async () => {
    const { pdfs } = await aufzeichnen("3.0");
    expect(pdfs).toEqual([]);
  });

  it("holt in Version 1.0 jedes PDF und den Auftrag danach frisch", async () => {
    const { pdfs, speicher } = await aufzeichnen("1.0");
    expect(pdfs).toEqual(["1", "2"]);
    expect([...speicher.antworten.keys()]).toEqual(expect.arrayContaining(["GET /Order/1", "GET /Order/1 nach PDF"]));
  });

  it("hört nach einer Änderung am Auftrag mit weiteren Auftrags-PDFs auf, und die Wiedergabe sieht die Änderung", async () => {
    const { pdfs, speicher } = await aufzeichnen("1.0", "1");
    expect(pdfs).toEqual(["1"]);
    // Wiedergabe wie createOrderPdfImporter: Stand vor und nach dem PDF unterscheiden sich wie bei sevDesk
    const wiedergabe = wiedergabeFetch({ antworten: speicher.antworten }, BASE);
    const client = new SevdeskClient({ apiKey: "web-sicherung", baseUrl: BASE, fetch: wiedergabe.fetch, minIntervalMs: 0, maxRetries: 0 });
    const vorher = await client.order("1");
    await client.orderPdf("1");
    const nachher = await client.order("1");
    expect([vorher.version, nachher.version]).toEqual(["1", "2"]);
    expect(wiedergabe.fehlend).toEqual([]);
  });
});
