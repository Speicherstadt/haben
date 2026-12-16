import { describe, expect, it } from "vitest";
import { SevdeskApiError, SevdeskClient } from "./client.ts";
import { blaettern } from "./seiten.ts";

/*
 * Blättern bei gleichem Sortierwert: sevDesk sortiert Listen wie GET /Voucher nach Datum und reicht bei gleichem Datum
 * an der Seitengrenze je Abfrage eine andere Reihenfolge aus. Ein Eintrag kommt dann auf zwei Seiten, ein anderer auf
 * keiner (Buchhaltungsversion 1.0 belegt: weniger Belege über Seiten als laut `total`). Erfundene Einträge.
 */

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

/**
 * Belege mit gleichem Datum; über Seiten zu 100 fehlt Nr. 100, Nr. 101 steht doppelt. Seiten anderer Größe sind
 * vollständig. `nieDa`: ein Beleg, den keine Seite liefert, obwohl `total` ihn zählt.
 */
function wackelndeListe(options: { total?: boolean; anzahl?: number; nieDa?: string } = {}) {
  const alle = Array.from({ length: options.anzahl ?? 150 }, (_, i) => ({ id: String(i + 1), voucherDate: "2026-05-12" }));
  const calls: URL[] = [];
  const fetchFn = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    calls.push(url);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit"));
    const total = url.searchParams.get("countAll") === "true" && options.total !== false ? { total: alle.length } : {};
    if (limit > 1000) return new Response("limit zu groß", { status: 400 });
    const seite = alle.slice(offset, offset + limit).filter((v) => v.id !== options.nieDa);
    if (limit === 100 && offset === 0) seite[99] = alle[100]!;
    return json({ objects: seite, ...total });
  }) as typeof fetch;
  const client = new SevdeskClient({ apiKey: "token", fetch: fetchFn, minIntervalMs: 0, sleep: async () => {} });
  return { client, calls };
}

async function ids(gen: AsyncGenerator<{ id: string | number }>): Promise<string[]> {
  const out: string[] = [];
  for await (const v of gen) out.push(String(v.id));
  return out;
}

describe("SevdeskClient: Seiten bei gleichem Sortierwert", () => {
  it("holt fehlende Einträge mit Seiten anderer Größe nach", async () => {
    const { client, calls } = wackelndeListe();
    const gefunden = await ids(client.vouchers());
    expect(gefunden).toHaveLength(150);
    expect(new Set(gefunden).size).toBe(150);
    expect(gefunden).toContain("100");
    expect(calls[0]!.searchParams.get("countAll")).toBe("true");
    expect(calls.at(-1)!.searchParams.get("limit")).toBe("1000");
  });

  it("fragt auch bei mehr als 1000 Einträgen höchstens 1000 je Anfrage ab", async () => {
    const { client, calls } = wackelndeListe({ anzahl: 2500 });
    expect(new Set(await ids(client.vouchers())).size).toBe(2500);
    expect(Math.max(...calls.map((c) => Number(c.searchParams.get("limit"))))).toBe(1000);
  });

  it("fragt nicht nach, wenn die Seiten alles enthalten", async () => {
    const alle = Array.from({ length: 120 }, (_, i) => ({ id: String(i + 1) }));
    const calls: URL[] = [];
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      calls.push(url);
      const offset = Number(url.searchParams.get("offset"));
      return json({ objects: alle.slice(offset, offset + Number(url.searchParams.get("limit"))), total: alle.length });
    }) as typeof fetch;
    const client = new SevdeskClient({ apiKey: "token", fetch: fetchFn, minIntervalMs: 0, sleep: async () => {} });
    expect(await ids(client.vouchers())).toHaveLength(120);
    expect(calls).toHaveLength(2);
  });

  it("ohne total: ein doppelter Eintrag bricht ab, weil dann einer fehlen kann", async () => {
    await expect(ids(wackelndeListe({ total: false }).client.vouchers())).rejects.toThrow(/doppelt, sevDesk nennt keine Gesamtzahl/);
  });

  it("bricht ab, statt still Einträge zu verlieren, wenn auch weitere Durchläufe nicht alle bringen", async () => {
    const { client } = wackelndeListe({ nieDa: "42" });
    await expect(ids(client.vouchers())).rejects.toThrow(SevdeskApiError);
    await expect(ids(wackelndeListe({ nieDa: "42" }).client.vouchers())).rejects.toThrow(/149 von 150/);
  });

  it("zählt eindeutige Einträge: eine volle Seite mit einem doppelten ist nicht vollständig", async () => {
    // Jede Seitengröße liefert einen doppelten statt Nr. 7
    const alle = Array.from({ length: 50 }, (_, i) => ({ id: String(i + 1) }));
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const offset = Number(url.searchParams.get("offset"));
      const seite = alle.slice(offset, offset + Number(url.searchParams.get("limit"))).map((v) => (v.id === "7" ? alle[7]! : v));
      return json({ objects: seite, total: alle.length });
    }) as typeof fetch;
    const client = new SevdeskClient({ apiKey: "token", fetch: fetchFn, minIntervalMs: 0, sleep: async () => {} });
    await expect(ids(client.vouchers())).rejects.toThrow(/49 von 50/);
  });

  it("nimmt einen Eintrag mit, der während des Abrufs dazukommt", async () => {
    const alle = Array.from({ length: 150 }, (_, i) => ({ id: String(i + 1) }));
    let anfragen = 0;
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      anfragen += 1;
      // Nach der ersten Seite kommt ein Beleg dazu; die zweite Seite zu 100 verliert Nr. 150
      if (anfragen === 2) alle.push({ id: "151" });
      const offset = Number(url.searchParams.get("offset"));
      const limit = Number(url.searchParams.get("limit"));
      const seite = alle.slice(offset, offset + limit).filter((v) => !(limit === 100 && v.id === "150"));
      return json({ objects: seite, ...(url.searchParams.get("countAll") ? { total: alle.length } : {}) });
    }) as typeof fetch;
    const client = new SevdeskClient({ apiKey: "token", fetch: fetchFn, minIntervalMs: 0, sleep: async () => {} });
    expect(new Set(await ids(client.vouchers())).size).toBe(151);
  });

  it("wechselt auf weitere Seitengrößen (999), wenn auch 1000 an der Seitengrenze verliert", async () => {
    const alle = Array.from({ length: 1500 }, (_, i) => ({ id: String(i + 1) }));
    const limits: number[] = [];
    const fetchFn = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const offset = Number(url.searchParams.get("offset"));
      const limit = Number(url.searchParams.get("limit"));
      limits.push(limit);
      // Sowohl bei limit=100 (Seite 10) als auch bei limit=1000 (Seite 1) liegt Nr. 1000 an der Seitengrenze und fällt raus
      const seite = alle.slice(offset, offset + limit).map((v) => ((limit === 100 || limit === 1000) && v.id === "1000" ? alle[1000]! : v));
      return json({ objects: seite, total: alle.length });
    }) as typeof fetch;
    const client = new SevdeskClient({ apiKey: "token", fetch: fetchFn, minIntervalMs: 0, sleep: async () => {} });
    const gefunden = await ids(client.vouchers());
    expect(gefunden).toHaveLength(1500);
    expect(gefunden).toContain("1000");
    expect(limits).toContain(999);
  });

  it("wertet total als Text aus und behandelt leere oder ungültige Angaben wie fehlend", async () => {
    const alle = Array.from({ length: 150 }, (_, i) => ({ id: String(i + 1) }));
    const clientMitTotal = (rawTotal: string) =>
      new SevdeskClient({
        apiKey: "token",
        minIntervalMs: 0,
        sleep: async () => {},
        fetch: (async (input: RequestInfo | URL) => {
          const url = new URL(String(input));
          const offset = Number(url.searchParams.get("offset") ?? 0);
          const limit = Number(url.searchParams.get("limit"));
          const seite = alle.slice(offset, offset + limit);
          if (limit === 100 && offset === 0) seite[99] = alle[100]!;
          return json({ objects: seite, total: rawTotal });
        }) as typeof fetch,
      });

    // sevDesk liefert total in der API als Zeichenkette („150“)
    expect(new Set(await ids(clientMitTotal("150").vouchers())).size).toBe(150);
    // Leerstring darf nicht zu 0 werden und einen fehlenden Eintrag verdecken
    await expect(ids(clientMitTotal("").vouchers())).rejects.toThrow(/doppelt, sevDesk nennt keine Gesamtzahl/);
    // Ungültige Angabe darf nicht als NaN einen vollständigen Abruf abbrechen
    const vollstaendig = new SevdeskClient({
      apiKey: "token",
      minIntervalMs: 0,
      sleep: async () => {},
      fetch: (async () => json({ objects: [{ id: "1" }, { id: "2" }], total: "abc" })) as typeof fetch,
    });
    expect(await ids(vollstaendig.vouchers())).toEqual(["1", "2"]);
  });

  it("bricht bei dauerhaft vollen Seiten nach maxPages ab", async () => {
    let aufrufe = 0;
    const seite = async ({ offset }: Record<string, string>) => {
      aufrufe += 1;
      const start = Number(offset);
      return { objects: [{ id: String(start + 1) }, { id: String(start + 2) }], total: null };
    };
    await expect(ids(blaettern("/Voucher", seite, { pageSize: 2, maxPages: 2 }))).rejects.toThrow(/Zu viele Seiten bei \/Voucher/);
    expect(aufrufe).toBe(2);
  });
});
