import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, STICHTAG, zahlungsstandTest } from "./test-sevdesk-zahlungsstand.ts";

/* Ein belegter Zahlungsstand bleibt, solange sevDesk nichts anderes nennt (#2645): fehlende Auskunft ist keine Änderung. Nur erfundene Daten. */
describe.skipIf(!testDatabaseUrl)("Zahlungsstand aus sevDesk: belegter Stand bleibt (Postgres)", { timeout: 60_000 }, () => {
  const { konto, haben, abruf, offen, detail } = zahlungsstandTest();
  const KLAR = { status: "paid", paymentHistoryIssue: null };
  // Einträge und Abrufe sollen nicht in dieselbe Millisekunde fallen
  const warte = () => new Promise((r) => setTimeout(r, 10));

  const clientMit = (fetch: typeof globalThis.fetch) => (signal?: AbortSignal) =>
    new haben.SevdeskClient({ apiKey: "x".repeat(32), signal, fetch, minIntervalMs: 0, maxRetries: 0, sleep: async () => {} });
  /** Lauf aus einer Sicherung der Web-Oberfläche, begonnen um `erstellt` */
  const sicherung = async (erstellt: Date, fetch: typeof globalThis.fetch = konto.fetch) => {
    await haben.launchSevdeskImport(actor, clientMit(fetch), { wait: true, web: { stichtag: STICHTAG, erstellt: erstellt.toISOString() } });
    expect(await haben.latestSevdeskImport()).toMatchObject({ status: "fertig", error: null });
  };

  describe("spätere Zahlungszeilen zu einer schon belegten Archivkopie", () => {
    // docs/sevdesk-zahlungen.md: Einen Beleg, den du löschst oder auf Entwurf zurücksetzt, nennt sevDesk nicht mehr: Sein letzter Stand bleibt
    it.each([
      ["Rechnung", "Invoice", "invoice/1", "100"],
      ["Beleg", "Voucher", "voucher/1", "50"],
    ] as const)("behält den letzten Stand: %s, Zahlung aufgehoben und auf Entwurf zurückgesetzt", async (_, art, id, entwurf) => {
      const anlegen = (felder = {}) => (art === "Invoice" ? konto.rechnung("1", felder) : konto.beleg("1", felder));
      anlegen();
      konto.zahlen(art, "1", { betrag: 119, datum: "2025-12-15" });
      await warte();
      await abruf();
      expect(await detail(id)).toMatchObject(KLAR);
      await warte();
      konto.aufheben(art, "1");
      anlegen({ status: entwurf });
      await abruf();
      expect(await detail(id)).toMatchObject(KLAR);
    });

    it("behält auch den letzten Stand einer Teilzahlung, die vor dem Zurücksetzen auf Entwurf aufgehoben wurde", async () => {
      konto.rechnung("1");
      konto.zahlen("Invoice", "1", { betrag: 50, datum: "2025-12-15" });
      await warte();
      await abruf();
      expect(await offen("invoice/1")).toMatchObject({ open: 6_900, openKnown: true });
      await warte();
      konto.aufheben("Invoice", "1");
      konto.rechnung("1", { status: "100" });
      await abruf();
      expect(await offen("invoice/1")).toMatchObject({ open: 6_900, openKnown: true });
    });

    // docs/sevdesk-zahlungen.md: Eine Sicherung aus der Web-Oberfläche trägt nur nach, wenn sie neuer ist als der Stand in Haben
    it("lässt den Stand nach einer älteren Sicherung, wie er ist", async () => {
      konto.rechnung("1");
      konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-01" });
      await warte();
      const beginn = new Date();
      const damals = new Map<string, string>();
      for (const pfad of ["/Invoice", "/InvoiceLog", "/CheckAccountTransactionLog"])
        damals.set(pfad, await (await konto.fetch(`https://my.sevdesk.de/api/v1${pfad}?limit=1000&offset=0`)).text());
      await warte();
      konto.aufheben("Invoice", "1");
      konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
      await warte();
      await abruf();
      expect(await detail("invoice/1")).toMatchObject(KLAR);
      const alt = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        const text = damals.get(url.pathname.replace("/api/v1", ""));
        if (text === undefined || Number(url.searchParams.get("offset") ?? 0) > 0) return konto.fetch(input, init);
        return new Response(text, { headers: { "content-type": "application/json" } });
      }) as typeof fetch;
      await sicherung(beginn, alt);
      expect(await detail("invoice/1")).toMatchObject(KLAR);
    });
  });

  // packages/import/src/sevdesk/web-sicherung/lauf.ts: `erstellt` ist der Beginn, ein Lauf wird bis zu 24 Stunden später fortgesetzt
  it("klärt beim ersten Import eine Zahlung, die während der Sicherung eingetragen wurde und in ihr steht", async () => {
    konto.rechnung("1");
    const beginn = new Date();
    await warte();
    konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
    await sicherung(beginn);
    expect(await detail("invoice/1")).toMatchObject(KLAR);
  });

  // Beide Adressen stehen nicht in der OpenAPI; sevdesk-payments.ts behandelt ihr 404 als „nicht vorhanden“
  it.each([
    ["Zahlung ohne Bankumsatz", "/InvoiceLog", { betrag: 119, datum: "2025-12-15", ohneBank: true }],
    ["Skonto", "/AccountingCorrection", { betrag: 116, datum: "2025-12-15", korrektur: { art: "CB" as const, betrag: 3 } }],
  ])("%s bleibt belegt, wenn %s bei einem späteren Abruf 404 liefert", async (_, pfad, zahlung) => {
    konto.rechnung("1");
    konto.zahlen("Invoice", "1", zahlung);
    await warte();
    await abruf();
    expect(await detail("invoice/1")).toMatchObject(KLAR);
    const ohne = (async (input: RequestInfo | URL, init?: RequestInit) =>
      new URL(String(input)).pathname.endsWith(pfad)
        ? new Response(JSON.stringify({ error: { message: "not found" } }), { status: 404, headers: { "content-type": "application/json" } })
        : konto.fetch(input, init)) as typeof fetch;
    haben.setSevdeskClientFactory(({ signal }) => clientMit(ohne)(signal));
    await abruf();
    expect(await detail("invoice/1")).toMatchObject(KLAR);
  });

  // docs/sevdesk-zahlungen.md: Unklar bleibt eine Teilzahlung auf einen Beleg, dessen Betrag du in sevDesk nach dem Abruf geändert hast
  it("führt eine erhöhte Rechnung auch dann als unklar, wenn die Teilzahlung gleich bleibt", async () => {
    konto.rechnung("1");
    await abruf();
    konto.zahlen("Invoice", "1", { betrag: 50, datum: "2025-12-15" });
    await warte();
    await abruf();
    expect(await offen("invoice/1")).toMatchObject({ open: 6_900, openKnown: true });
    konto.aufheben("Invoice", "1");
    konto.rechnung("1", { sumNet: "200", sumTax: "38", sumGross: "238" });
    konto.zahlen("Invoice", "1", { betrag: 50, datum: "2025-12-15" });
    await warte();
    await abruf();
    expect(await offen("invoice/1")).toMatchObject({ openKnown: false });
  });
});
