import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SevdeskClient } from "./client.ts";

type Beleg = { beleg: string; einzelabruf: Record<string, unknown>[]; massenabruf: Record<string, unknown>[] };
const fixture = JSON.parse(readFileSync(new URL("../../test-fixtures/sevdesk/buchhaltung-1.0/positionen-massenabruf.json", import.meta.url), "utf8")) as Record<
  "Invoice" | "Order" | "CreditNote" | "Voucher",
  Beleg[]
> & { vorlageNurImMassenabruf: Record<string, unknown> };

function client(answer: (path: string, offset: number) => unknown[]) {
  const calls: string[] = [];
  const c = new SevdeskClient({
    apiKey: "token",
    minIntervalMs: 0,
    sleep: async () => {},
    fetch: (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api\/v1/, "");
      calls.push(`${path}?${url.searchParams.toString()}`);
      return new Response(JSON.stringify({ objects: answer(path, Number(url.searchParams.get("offset"))) }), {
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch,
  });
  return { c, calls };
}

describe("Positionen im Massenabruf (Version 1.0)", () => {
  it.each([
    ["invoice", "/InvoicePos", "Invoice"],
    ["order", "/OrderPos", "Order"],
    ["creditNote", "/CreditNotePos", "CreditNote"],
  ] as const)("ordnet %s je Beleg zu, wie der Abruf je Beleg", async (kind, path, art) => {
    const alle = [...fixture[art].flatMap((b) => b.massenabruf), ...(art === "Invoice" ? [fixture.vorlageNurImMassenabruf] : [])];
    const { c, calls } = client((p, offset) => (p === path && offset === 0 ? alle : []));
    const byBeleg = await c.allDocumentPositions(kind);
    for (const b of fixture[art]) expect(byBeleg.get(b.beleg)).toEqual(b.einzelabruf);
    expect(calls).toEqual([`${path}?countAll=true&limit=100&offset=0`]);
  });

  it("ordnet Belegpositionen über voucher zu", async () => {
    const alle = fixture.Voucher.flatMap((b) => b.massenabruf);
    const { c } = client((p, offset) => (p === "/VoucherPos" && offset === 0 ? alle : []));
    const byBeleg = await c.allVoucherPositions();
    for (const b of fixture.Voucher) expect(byBeleg.get(b.beleg)).toEqual(b.einzelabruf);
  });

  it("blättert über volle Seiten und lässt Positionen ohne Beleg weg", async () => {
    const seite = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `${n}-${i}`, invoice: { id: String(i % 3), objectName: "Invoice" } }));
    const { c, calls } = client((_, offset) => (offset === 0 ? seite(100) : offset === 100 ? [...seite(5), { id: "x", invoice: null }] : []));
    const byBeleg = await c.allDocumentPositions("invoice");
    expect([...byBeleg.values()].reduce((n, l) => n + l.length, 0)).toBe(105);
    expect(calls).toHaveLength(2);
  });
});
