import { aufzeichnenderFetch, SevdeskClient, sevdeskSicherungsplan, speicherImArbeitsspeicher, type SevWebAntwort, teilBauen } from "@haben/import";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, zahlungsstandTest } from "./test-sevdesk-zahlungsstand.ts";

/* #2645: Der Zahlungsstand kommt von außen, aus Antworten von sevDesk oder einer hochgeladenen Sicherung. Kaputte Werte darin dürfen
 * weder den Abruf abbrechen noch spätere Stände aussperren. */
const BASIS = "https://my.sevdesk.de/api/v1";

describe.skipIf(!testDatabaseUrl)("Zahlungsstand aus fremden Antworten und Sicherungen (Postgres)", { timeout: 60_000 }, () => {
  const { konto, haben, abruf, offen, detail, nachtraege } = zahlungsstandTest();

  /** Echte ZIP wie aus dem Skript, mit dem Stand des Kontos von jetzt */
  const sichern = async (erstellt: string) => {
    const speicher = speicherImArbeitsspeicher();
    const { fetch } = aufzeichnenderFetch({ fetch: konto.fetch, speicher, origin: "https://my.sevdesk.de", baseUrl: BASIS });
    const browser = new SevdeskClient({ apiKey: "web-sitzung", baseUrl: BASIS, fetch, minIntervalMs: 0, maxRetries: 0 });
    await sevdeskSicherungsplan(browser, { stichtag: "2026-01-31" });
    const kopf = { sicherung: crypto.randomUUID(), erstellt, stichtag: "2026-01-31", origin: "https://my.sevdesk.de" };
    return [{ name: "teil-1.zip", bytes: teilBauen(kopf, 1, 1, [...speicher.antworten] as [string, SevWebAntwort][]) }];
  };
  const hochladen = async (erstellt: string) => {
    await haben.startSevdeskWebImport(actor, await sichern(erstellt), { wait: true });
    expect(await haben.latestSevdeskImport()).toMatchObject({ status: "fertig", error: null });
  };
  const jetzt = () => new Date().toISOString();

  describe("Zeitstempel der Sicherung", () => {
    it("sperrt mit einem Zeitstempel in der Zukunft beim ersten Abruf keine spätere Sicherung aus", async () => {
      konto.rechnung("1");
      await hochladen("2099-01-01T00:00:00.000Z");
      konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
      await hochladen(jetzt());
      expect((await detail("invoice/1")).status).toBe("paid");
      expect(await offen("invoice/1")).toBeUndefined();
    });

    it("sperrt mit einem Zeitstempel in der Zukunft beim Nachtrag keine spätere Sicherung aus", async () => {
      konto.rechnung("1");
      await hochladen(jetzt());
      konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
      await hochladen("2099-01-01T00:00:00.000Z");
      konto.aufheben("Invoice", "1");
      await hochladen(jetzt());
      expect((await detail("invoice/1")).status).toBe("open");
    });

    it.each(["gestern", "2025-99-99T00:00:00.000Z", ""])("nimmt eine Sicherung mit dem Zeitstempel „%s“ nicht an", async (erstellt) => {
      konto.rechnung("1");
      await expect(hochladen(erstellt)).rejects.toThrow(/Sicherung/);
    });

    it("zählt eine Zahlung, die erst nach dem Beginn der Sicherung eingetragen wurde, nicht zu ihrem Stand", async () => {
      konto.rechnung("1");
      await abruf();
      const beginn = jetzt();
      await new Promise((r) => setTimeout(r, 5));
      konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
      await hochladen(beginn);
      expect(await detail("invoice/1")).toMatchObject({ paymentHistoryIssue: expect.stringMatching(/0,00\s€ von 119,00\s€/) });
      await hochladen(jetzt());
      expect(await detail("invoice/1")).toMatchObject({ paymentHistoryIssue: null, payment: { status: "balanced" } });
    });
  });

  describe("kaputte Werte zu einem Beleg", () => {
    it("meldet ihn schon beim ersten Abruf genau einmal, sperrt ihn und klärt die anderen", async () => {
      for (const id of ["1", "2"]) {
        konto.rechnung(id);
        konto.zahlen("Invoice", id, { betrag: 119, datum: "2025-12-15" });
      }
      konto.zustand.verfremden = (body, p) =>
        p === "/CheckAccountTransactionLog" ? body.replace('"object":{"id":"2"', '"text":"a\\u0000b","object":{"id":"2"') : body;
      const { progress } = await abruf();
      expect(progress.failed).toMatchObject([{ lexofficeId: "invoice/2", number: "RE-2" }]);
      expect(await detail("invoice/1")).toMatchObject({ paymentHistoryIssue: null });
      expect(await detail("invoice/2")).toMatchObject({ paymentHistoryIssue: expect.stringMatching(/Zahlungshistorie/) });
    });

    it("trägt die anderen Belege nach und sperrt den mit Nulldatum als Zahltag", async () => {
      konto.rechnung("1");
      konto.rechnung("2");
      await abruf();
      konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
      konto.zahlen("Invoice", "2", { betrag: 119, datum: "0000-00-00" });
      await abruf();
      expect(await offen("invoice/1")).toBeUndefined();
      expect(await offen("invoice/2")).toMatchObject({ openKnown: false });
    });

    // Ob die Zahlung zur Belegliste gehört, sagt ein unlesbarer Zeitpunkt nicht. Den 30. Februar liest JavaScript als 2. März
    it.each(["0000-00-00T00:00:00+00:00", "gestern", "2099-02-30T10:00:00+01:00"])(
      "sperrt den nachgetragenen Stand, zu dem eine Zuordnung ohne lesbaren Zeitpunkt gehört: %s",
      async (create) => {
        const UNLESBAR = { paymentHistoryIssue: expect.stringMatching(/Zahlungshistorie unvollständig: .*lesbar/) };
        for (const id of ["1", "2", "3"]) konto.rechnung(id);
        await abruf();
        konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
        for (const id of ["2", "3"]) konto.zahlen("Invoice", id, { betrag: 119, datum: "2026-01-10" });
        // Rechnung 3 führt sevDesk weiter als offen, nennt dazu aber eine Zahlung
        konto.rechnung("3");
        konto.zustand.verfremden = (body, p) => {
          if (p !== "/CheckAccountTransactionLog") return body;
          const { objects } = JSON.parse(body) as { objects: { object: { id: string } }[] };
          return JSON.stringify({ objects: objects.map((o) => (o.object.id === "1" ? o : { ...o, create })) });
        };
        for (const _ of ["erster Abruf", "nächster Abruf"]) {
          expect((await abruf()).progress.failed).toEqual([]);
          expect(await offen("invoice/1")).toBeUndefined();
          for (const id of ["invoice/2", "invoice/3"]) {
            expect(await detail(id)).toMatchObject(UNLESBAR);
            expect(await offen(id)).toMatchObject({ openKnown: false });
            expect(await nachtraege(id)).toHaveLength(1);
          }
        }
      },
    );

    it.each([
      ["im geänderten Beleg", "/Invoice", '"invoiceNumber":"RE-2"', '"invoiceNumber":"RE-2","headText":"a\\u0000b"'],
      ["in einer Zuordnung", "/CheckAccountTransactionLog", '"object":{"id":"2"', '"text":"a\\u0000b","object":{"id":"2"'],
    ])("trägt die anderen Belege nach und meldet den mit einem NUL-Zeichen %s", async (_, pfad, alt, neu) => {
      konto.rechnung("1");
      konto.rechnung("2");
      await abruf();
      konto.zahlen("Invoice", "1", { betrag: 119, datum: "2025-12-15" });
      konto.zahlen("Invoice", "2", { betrag: 119, datum: "2025-12-15" });
      konto.zustand.verfremden = (body, p) => (p === pfad ? body.replace(alt, neu) : body);
      const { progress } = await abruf();
      expect(progress.failed).toMatchObject([{ lexofficeId: "invoice/2", number: "RE-2", message: expect.stringMatching(/Zahlungen/) }]);
      expect(await offen("invoice/1")).toBeUndefined();
      expect(await nachtraege("invoice/2")).toEqual([]);
      konto.zustand.verfremden = (body) => body;
      await abruf();
      expect(await offen("invoice/2")).toBeUndefined();
    });
  });
});
