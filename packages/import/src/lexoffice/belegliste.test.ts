import { describe, expect, it } from "vitest";
import { LexofficeClient } from "./client.ts";

/*
 * Grenze der Belegliste (#4520). Doku, „Paging of Resources“: höchstens 10.000 Einträge je Abfrage, darüber der Fehler
 * „Maximum search window size exceeded“; totalElements nennt höchstens 10.000. Mit welchem Status der Fehler kommt und ob er
 * schon auf der ersten Seite steht, sagt sie nicht: deshalb alle Varianten.
 */
const LIMIT = 10_000;
type Voucher = { id: string; voucherType: string; createdDate: string; voucherDate?: string };
type Beyond = "gekappt" | "fehler ab der grenze" | "fehler auf der ersten seite";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const day = (offset: number) => new Date(Date.UTC(2015, 0, 1 + offset)).toISOString().slice(0, 10);
const vouchers = (count: number, perDay: number): Voucher[] =>
  Array.from({ length: count }, (_, i) => ({ id: `b${i}`, voucherType: "invoice", createdDate: `${day(Math.floor(i / perDay))}T00:30:00.000+01:00` }));

function setup(all: Voucher[], beyond: Beyond) {
  const queries: URLSearchParams[] = [];
  const fetchFn = (async (input: RequestInfo | URL) => {
    const q = new URL(String(input)).searchParams;
    queries.push(q);
    const [from, to] = [q.get("createdDateFrom") ?? "", q.get("createdDateTo") ?? "9999"];
    const hits = q.get("archived") === "true" ? [] : all.filter((v) => v.createdDate.slice(0, 10) >= from && v.createdDate.slice(0, 10) <= to);
    const [page, size] = [Number(q.get("page")), Number(q.get("size"))];
    const exceeded = beyond === "fehler auf der ersten seite" ? hits.length > LIMIT : (page + 1) * size > LIMIT;
    if (beyond !== "gekappt" && exceeded) return json({ message: "Maximum search window size exceeded" }, 400);
    const total = Math.min(hits.length, LIMIT);
    const totalPages = Math.ceil((beyond === "gekappt" ? total : hits.length) / size);
    return json({ content: hits.slice(page * size, Math.min((page + 1) * size, total)), last: page + 1 >= totalPages, totalPages, totalElements: total });
  }) as typeof fetch;
  const client = new LexofficeClient({ apiKey: "k", fetch: fetchFn, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} });
  const ids = async () => {
    const out: string[] = [];
    for await (const v of client.voucherList(["invoice"])) out.push(v.id);
    return out;
  };
  return { ids, queries };
}

describe("Belegliste über der Grenze von 10.000 Einträgen", () => {
  it.each<Beyond>(["gekappt", "fehler ab der grenze", "fehler auf der ersten seite"])("liefert jeden Beleg einmal (%s)", async (beyond) => {
    const all = vouchers(10_250, 4);
    expect(await setup(all, beyond).ids()).toEqual(all.map((v) => v.id));
  });

  it("fragt darunter wie bisher ohne Datumsfilter", async () => {
    const { ids, queries } = setup(vouchers(300, 4), "gekappt");
    expect(await ids()).toHaveLength(300);
    expect(queries).toHaveLength(3);
    expect(queries.some((q) => q.has("createdDateFrom") || q.has("createdDateTo"))).toBe(false);
  });

  it("meldet mehr Belege an einem Tag, als die Abfrage liefert, statt sie wegzulassen", async () => {
    await expect(setup(vouchers(10_250, 20_000), "gekappt").ids()).rejects.toThrow("10.000 Belege am 01.01.2015");
  });

  it("reicht andere Fehler durch", async () => {
    const fetchFn = (async () => json({ message: "Bad Request" }, 400)) as unknown as typeof fetch;
    const client = new LexofficeClient({ apiKey: "k", fetch: fetchFn, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} });
    await expect(client.voucherList(["invoice"]).next()).rejects.toThrow("Lexware-API-Fehler 400");
  });
});
