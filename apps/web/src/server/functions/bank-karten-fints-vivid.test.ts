import { VividApiError } from "@haben/import";
import { type FintsTestbank, type FintsTestbankUmsatz, startFintsTestbank } from "@haben/import/fints-testbank";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loesungFuer } from "../../lib/verbindungen.ts";
import { fakeVivid, konto, umsatz } from "../modules/bank/test-vivid.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../test-db.ts";

/*
 * Was Karte und Zeile eines Kontos nach einem gescheiterten Abruf über FinTS und Vivid zeigen, wie bei Enable Banking
 * (bank-karten.test.ts): den Fehlschlag am Konto, daneben den letzten Import, und einen offenen Konflikt vor einem Ausfall.
 */

const ACTOR = "test-user";
const PRODUKT = "HABENTESTPRODUKT01";
const IBAN = { a: "DE02120300000000202051", b: "DE12500105170648489890" };
/** Der planmäßige Lauf vergleicht mit „Zuletzt abgerufen“ aus der echten Uhr */
const inTagen = (tage: number) => new Date(Date.now() + tage * 86_400_000);

describe.skipIf(!testDatabaseUrl)("Karten nach einem Abruf über FinTS und Vivid (Postgres)", () => {
  let sql: postgres.Sql;
  let bank: typeof import("../modules/bank/index.ts");
  let karten: typeof import("./bank-karten.ts");

  beforeAll(async () => {
    sql = await setupTestDb();
    process.env.FINTS_PRODUKT_ID = PRODUKT;
    bank = await import("../modules/bank/index.ts");
    karten = await import("./bank-karten.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(
      sql,
    )`truncate abruf_laeufe, import_sources, fints_connections, vivid_connections, bank_connections, bank_transactions, bank_imports, bank_accounts cascade`;
    for (const [name, iban] of Object.entries(IBAN)) await bank.createAccount(ACTOR, { name, iban, purpose: "geschaeft" });
  });

  const alleKarten = async () => (await karten.abrufUndKarten(await bank.listAccounts())).karten.karten;
  /** Je Konto ein Wert aus seiner Karte */
  const jeKonto = async <T>(wert: (karte: Awaited<ReturnType<typeof alleKarten>>[number]) => T) =>
    Object.fromEntries((await alleKarten()).map((k) => [k.name, wert(k)]));
  /** Status mit Knopf, bei „Fehlgeschlagen“ auch der Grund */
  const stand = () => jeKonto((k) => k.status && [k.status.text, ...(k.status.text === "Fehlgeschlagen" ? [k.fehler] : []), loesungFuer(k)?.label].join(" | "));
  const zuletzt = () => jeKonto((k) => k.quelle);
  /** Legt ein Konto still, ohne die Prüfung auf offene Umsätze, und gibt seine ID zurück */
  async function stilllegen(name: string): Promise<string> {
    const [konto] = await sql`update bank_accounts set closed_on = current_date where name = ${name} returning id`;
    return konto!.id;
  }

  describe("FinTS", () => {
    let testbank: FintsTestbank;
    /** Ab hier antwortet die Bank nicht mehr: nachdem sie die Umsätze des ersten Kontos geschickt hat */
    let ausfallNachDemErsten = false;
    /** Ebenso, aber die Bank lehnt die PIN ab */
    let abgelehntNachDemErsten = false;
    const umsaetze: Record<string, FintsTestbankUmsatz[]> = {
      get [IBAN.a]() {
        if (ausfallNachDemErsten) testbank.zustand.nichtErreichbar = true;
        if (abgelehntNachDemErsten) testbank.zustand.pins = ["99999"];
        return [];
      },
      [IBAN.b]: [],
    };
    const STOERUNG = expect.stringMatching(/^Fehlgeschlagen \| .*503.* \| Jetzt abrufen$/);
    const ABGELEHNT = "Fehlgeschlagen | PIN ungültig. (9942) | Zugang ändern";
    const FREIGABE = "Freigabe nötig | Jetzt abrufen";

    beforeAll(async () => {
      testbank = await startFintsTestbank({
        produktId: PRODUKT,
        bankname: "Testbank",
        konten: [
          { iban: IBAN.a, nummer: "0000202051", name: "Girokonto" },
          { iban: IBAN.b, nummer: "0648489890", name: "Tagesgeld" },
        ],
        umsaetze,
      });
    });

    afterAll(async () => {
      await testbank?.schliessen();
    });

    beforeEach(async () => {
      ausfallNachDemErsten = abgelehntNachDemErsten = false;
      Object.assign(testbank.zustand, { nichtErreichbar: false, scaBeiUmsaetzen: false, freigegeben: false, pins: ["12345"] });
    });

    /** Verbindet beide Konten, auch erneut über „Zugang ändern“, und beginnt den ersten Abruf */
    async function zugangEintragen() {
      const wahl = await bank.fintsVerbinden(ACTOR, { blz: "12030000", url: testbank.url, benutzer: "max", pin: "12345" });
      if (wahl.art !== "verfahren") throw new Error("Verfahren erwartet");
      const konten = await bank.fintsFortsetzen(ACTOR, wahl.vorgang, { verfahren: 921 });
      if (konten.art !== "konten") throw new Error("Kontenwahl erwartet");
      return bank.fintsFortsetzen(ACTOR, konten.vorgang, { konten: Object.values(IBAN) });
    }

    /** Verbindet beide Konten und holt sie einmal */
    async function verbinden(): Promise<string> {
      expect(await zugangEintragen()).toMatchObject({ art: "fertig", ok: true });
      const [verbindung] = await sql`select id from fints_connections`;
      return verbindung!.id;
    }

    /** Zeitpunkt des letzten Imports an jeder Karte; der des Laufs, etwas später, zählt ab hier nicht mehr */
    async function letzterImport() {
      await sql`update fints_connections set last_sync_at = now() - interval '3 days'`;
      const vorher = await zuletzt();
      expect(vorher.a).toMatch(/^FinTS · heute/);
      return vorher;
    }

    it("ein Netzfehler steht an jedem Konto, bis ein Abruf gelingt; die Verbindung bleibt aktiv", async () => {
      const id = await verbinden();
      expect(await stand()).toEqual({ a: null, b: null });
      testbank.zustand.nichtErreichbar = true;
      expect((await bank.runDueFintsSyncs(inTagen(2))).errors).toHaveLength(1);
      expect(await stand()).toEqual({ a: STOERUNG, b: STOERUNG });
      expect((await bank.listFintsConnections())[0]!.status).toBe("aktiv");

      testbank.zustand.nichtErreichbar = false;
      expect(await bank.fintsAbrufen(ACTOR, id)).toMatchObject({ art: "fertig", ok: true });
      expect(await stand()).toEqual({ a: null, b: null });
    });

    it("ein Konto, das der Lauf vor dem Ausfall noch geholt hat, meldet keinen Fehler", async () => {
      const id = await verbinden();
      ausfallNachDemErsten = true;
      expect(await bank.fintsAbrufen(ACTOR, id)).toMatchObject({ art: "fertig", ok: false });
      expect(await stand()).toEqual({ a: null, b: STOERUNG });
    });

    it("lehnt die Bank erst nach dem ersten Konto ab, steht die Ablehnung an beiden: Sie hält die ganze Verbindung an", async () => {
      const id = await verbinden();
      abgelehntNachDemErsten = true;
      expect(await bank.fintsAbrufen(ACTOR, id)).toMatchObject({ art: "fertig", ok: false });
      expect(await stand()).toEqual({ a: ABGELEHNT, b: ABGELEHNT });
    });

    it("nennt die Bank ein Konto nicht mehr, steht der Weg „Zugang ändern“ an allen Konten", async () => {
      const id = await verbinden();
      await sql`update fints_connections set accounts = jsonb_set(accounts, '{0,iban}', '"DE75512108001245126199"')`;
      expect(await bank.fintsAbrufen(ACTOR, id)).toMatchObject({ art: "fertig", ok: false });
      const weg = "Fehlgeschlagen | Die Bank meldet das Konto …6199 nicht mehr. Wähle unter „Zugang ändern“ die Konten neu. | Zugang ändern";
      expect(await stand()).toEqual({ a: weg, b: weg });
    });

    it("ein stillgelegtes Konto bekommt vom Ausfall nichts mit, auch wenn es wieder aufgenommen wird", async () => {
      await verbinden();
      const vorher = await letzterImport();
      const a = await stilllegen("a");
      testbank.zustand.nichtErreichbar = true;
      await bank.runDueFintsSyncs(inTagen(2));
      await bank.reopenAccount(ACTOR, a);
      expect(await stand()).toEqual({ a: null, b: STOERUNG });
      expect(await zuletzt()).toEqual(vorher);
    });

    it("nach einem Ausfall und „Zugang ändern“, bei dem die Freigabe abgebrochen wird, steht weiter der letzte Import da", async () => {
      await verbinden();
      const vorher = await letzterImport();
      testbank.zustand.nichtErreichbar = true;
      await bank.runDueFintsSyncs(inTagen(2));
      Object.assign(testbank.zustand, { nichtErreichbar: false, scaBeiUmsaetzen: true });
      const schritt = await zugangEintragen();
      if (schritt.art !== "tan") throw new Error("TAN erwartet");
      bank.fintsVerwerfen(ACTOR, schritt.vorgang);
      expect(await zuletzt()).toEqual(vorher);
    });

    it.each([
      ["einem Netzfehler", () => ({ nichtErreichbar: true }), STOERUNG],
      ["einer verlangten TAN", () => ({ scaBeiUmsaetzen: true }), FREIGABE],
      ["einer abgelehnten PIN", () => ({ pins: ["99999"] }), ABGELEHNT],
    ])("nach %s im planmäßigen Lauf steht der letzte Import da, nicht der Fehlversuch", async (_grund, zustand, status) => {
      await verbinden();
      const vorher = await letzterImport();
      Object.assign(testbank.zustand, zustand());
      expect((await bank.runDueFintsSyncs(inTagen(2))).errors).toHaveLength(1);
      expect(await zuletzt()).toEqual(vorher);
      expect(await stand()).toEqual({ a: status, b: status });
    });

    it("wartet die Bank auf eine Freigabe, bleibt es dabei, auch wenn „Jetzt abrufen“ danach am Netz scheitert", async () => {
      const id = await verbinden();
      testbank.zustand.scaBeiUmsaetzen = true;
      await bank.runDueFintsSyncs(inTagen(2));
      testbank.zustand.nichtErreichbar = true;
      expect(await bank.fintsAbrufen(ACTOR, id)).toMatchObject({ art: "fertig", ok: false });
      expect(await stand()).toEqual({ a: FREIGABE, b: FREIGABE });
    });
  });

  describe("Vivid", () => {
    const api = fakeVivid([konto("konto-a", IBAN.a, "Hauptkonto"), konto("konto-b", IBAN.b, "Rücklage")]);
    const ausfall = new VividApiError("Vivid hat gerade eine Störung (HTTP 503).", 503, "service_unavailable", "/api/v1/accounts/current/list");
    const abgelehnt = new VividApiError("Der API-Schlüssel ist abgelaufen.", 401, "key_expired", "/api/v1/accounts/current/list");
    const STOERUNG = `Fehlgeschlagen | ${ausfall.message} | Jetzt abrufen`;
    const ABGELEHNT = `Fehlgeschlagen | ${abgelehnt.message} | Zugang ändern`;
    const vorgestern = inTagen(-2).toISOString().slice(0, 10);
    const liefern = (betrag: string) => (api.state.transactions = { "konto-a": [umsatz("v-1", vorgestern, betrag, { account_id: "konto-a" })] });

    beforeEach(() => {
      api.state.abgelehnt = null;
      api.state.fehlerAmKonto = {};
      liefern("-12.50");
      bank.setVividClientFactory((o) => api.client(o.apiKey));
    });

    async function verbinden(): Promise<string> {
      // Ohne Beginn ruft Haben ab Jahresanfang ab: Anfang Januar liegt der Umsatz von vorgestern davor
      expect(await bank.vividVerbinden(ACTOR, { apiKey: "vivid_sk_v1_karten", fetchFrom: vorgestern })).toMatchObject({ ok: true, neu: 1 });
      return (await bank.listVividConnections())[0]!.id;
    }

    it("nach einem Ausfall im planmäßigen Lauf steht der letzte Import da, nicht der Fehlversuch", async () => {
      await verbinden();
      const vorher = await zuletzt();
      expect(vorher.a).toMatch(/^Vivid · heute/);
      api.state.abgelehnt = ausfall;
      expect((await bank.runDueVividSyncs(inTagen(2))).errors).toHaveLength(1);
      expect(await zuletzt()).toEqual(vorher);
      expect(await stand()).toEqual({ a: STOERUNG, b: STOERUNG });
    });

    it("ein stillgelegtes Konto bekommt vom Ausfall nichts mit, auch wenn es wieder aufgenommen wird", async () => {
      await verbinden();
      const vorher = await zuletzt();
      const b = await stilllegen("b");
      api.state.abgelehnt = ausfall;
      await bank.runDueVividSyncs(inTagen(2));
      await bank.reopenAccount(ACTOR, b);
      expect(await stand()).toEqual({ a: STOERUNG, b: null });
      expect(await zuletzt()).toEqual(vorher);
    });

    it("ein Konflikt bleibt „Konflikt“ mit „Klären“, auch wenn Vivid danach ausfällt", async () => {
      const id = await verbinden();
      liefern("-13.00");
      expect(await bank.vividAbrufen(ACTOR, id)).toMatchObject({ ok: false });
      const konflikt = { a: "Konflikt | Klären" };
      expect(await stand()).toEqual({ ...konflikt, b: null });
      api.state.abgelehnt = ausfall;
      await bank.vividAbrufen(ACTOR, id);
      expect(await stand()).toEqual({ ...konflikt, b: STOERUNG });
    });

    it("ein abgelehnter Schlüssel steht an jedem Konto, auch an dem mit Konflikt: Erst ein neuer bringt den Abruf wieder in Gang", async () => {
      const id = await verbinden();
      liefern("-13.00");
      await bank.vividAbrufen(ACTOR, id);
      api.state.abgelehnt = abgelehnt;
      await bank.vividAbrufen(ACTOR, id);
      expect(await stand()).toEqual({ a: ABGELEHNT, b: ABGELEHNT });
    });
  });
});
