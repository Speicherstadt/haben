import { EnableBankingClient } from "@haben/import";
import { generateKeyPairSync } from "node:crypto";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const ACTOR = "test-user";
const HEUTE = "2026-10-20";
const JAHRESBEGINN = "2026-01-01";
/** Die letzten 89 Tage vor HEUTE */
const RUECKFALL = "2026-07-23";
const privateKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();

// Antworten wie von Enable Banking (ErrorResponse und ErrorCode, https://enablebanking.com/docs/api/reference/)
const BANK_ANTWORTET_NICHT = { code: 408, error: "ASPSP_TIMEOUT", message: "Timeout interacting with ASPSP" };
const FEHLER_DER_BANK = { code: 400, error: "ASPSP_ERROR", message: "Error interacting with ASPSP" };
const ZEITRAUM_ABGELEHNT = {
  code: 422,
  error: "WRONG_TRANSACTIONS_PERIOD",
  message: "Wrong transactions period requested",
  detail: { message: "You can not access transactions more than 90 days in the past." },
};
type Fehler = { code: number; error?: string; message: string };
/** Der Satz, den Haben zu der Antwort zeigt (packages/import/src/enablebanking/client.ts) */
const MELDUNG: Record<string, string> = {
  ASPSP_TIMEOUT: "Die Bank antwortet gerade nicht (HTTP 408). Versuche es später noch einmal.",
  ASPSP_ERROR: "Die Bank meldet einen Fehler, meist eine vorübergehende Störung (HTTP 400). Versuche es später noch einmal.",
  WRONG_TRANSACTIONS_PERIOD: "Die Bank gibt Umsätze aus diesem Zeitraum nicht heraus (HTTP 422). Importiere die fehlenden Tage als Datei.",
};
const NEU_ANMELDEN = "Melde dich mit „Neu anmelden“ noch einmal bei der Bank an.";
const GEKUERZT = "Die Bank gibt Umsätze ab 01.01.2026 nicht heraus, abgerufen sind sie ab 23.07.2026. Fehlende ältere lassen sich als Datei importieren.";

const UMSATZ_IM_MAERZ = {
  entry_reference: "r1",
  status: "BOOK",
  transaction_amount: { currency: "EUR", amount: "3.00" },
  credit_debit_indicator: "DBIT",
  booking_date: "2026-03-02",
  creditor: { name: "Bäckerei" },
  remittance_information: ["Einkauf"],
};

/** Nur eine Ablehnung des Zeitraums führt zum kürzeren Abruf: Nach einem Ausfall fehlten ältere Umsätze sonst ohne Hinweis */
describe.skipIf(!testDatabaseUrl)("Abruf über Enable Banking: Ausfall der Bank und abgelehnter Zeitraum (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let sql: postgres.Sql;
  /** Je Konto die Antworten auf die nächsten Abrufe der Umsätze; danach liefert die Bank */
  const fehler: Record<string, Fehler[]> = {};
  /** Abrufe der Umsätze in ihrer Reihenfolge, als „Konto ab Tag“ */
  const abrufe: string[] = [];

  const antworten = (async (url: string) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith("/details")) return Response.json(BANK_ANTWORTET_NICHT, { status: BANK_ANTWORTET_NICHT.code });
    if (!pathname.endsWith("/transactions")) return Response.json({ balances: [] });
    const uid = pathname.split("/")[2]!;
    const ab = searchParams.get("date_from")!;
    abrufe.push(`${uid} ab ${ab}`);
    const antwort = fehler[uid]?.shift();
    if (antwort?.code === 0) throw new TypeError(antwort.message);
    if (antwort) return Response.json(antwort, { status: antwort.code });
    return Response.json({ transactions: ab <= UMSATZ_IM_MAERZ.booking_date ? [UMSATZ_IM_MAERZ] : [] });
  }) as unknown as typeof fetch;

  beforeAll(async () => {
    sql = await setupTestDb();
    Object.assign(process.env, { ENABLE_BANKING_APP_ID: "app-1", ENABLE_BANKING_KEY: "unbenutzt" });
    bank = await import("./index.ts");
    bank.setEnableBankingClientFactory((o) => new EnableBankingClient({ ...o, privateKey, fetch: antworten, sleep: async () => {} }));
  }, 60_000);

  beforeEach(() => {
    abrufe.length = 0;
  });

  afterAll(async () => {
    await sql?.end();
  });

  /** Verbindung mit einem Konto je Kennung und IBAN */
  async function verbinden(konten: Record<string, string>, syncedTo: string | null = null): Promise<string> {
    const { encrypt } = await import("../../crypto.ts");
    const accounts = [];
    for (const [uid, iban] of Object.entries(konten)) {
      const konto = await bank.createAccount(ACTOR, { name: uid, iban, purpose: "geschaeft" });
      accounts.push({ uid, iban, name: uid, bankAccountId: konto.id, syncedTo, identificationHash: `hash-${uid}` });
    }
    const [verbindung] = await sql`insert into bank_connections (aspsp_name, aspsp_country, psu_type, status, ciphertext, accounts, valid_until)
      values ('Testbank', 'DE', 'business', 'aktiv', ${encrypt(Buffer.from("sitzung"))}, ${JSON.stringify(accounts)}::jsonb, '2099-12-31') returning id`;
    return verbindung!.id;
  }

  /** Hinweise der Abrufe im Importprotokoll und im Abrufprotokoll */
  async function hinweise(id: string): Promise<{ importe: string[]; laeufe: (string | null)[] }> {
    const importe = await sql`select i.warnings from bank_imports i, bank_connections c
      where c.id = ${id} and i.bank_account_id::text in (select a ->> 'bankAccountId' from jsonb_array_elements(c.accounts) a)`;
    const laeufe = await sql`select meldung from abruf_laeufe where verbindung_id = ${id} order by id`;
    return { importe: importe.flatMap((i) => i.warnings as string[]), laeufe: laeufe.map((l) => l.meldung) };
  }

  async function abrufstand(id: string): Promise<(string | null)[]> {
    const [verbindung] = await sql`select accounts from bank_connections where id = ${id}`;
    return verbindung!.accounts.map((a: { syncedTo: string | null }) => a.syncedTo);
  }

  it.each([
    [BANK_ANTWORTET_NICHT, "a", "DE12500105170648489890", "b", "DE02120300000000202051"],
    [FEHLER_DER_BANK, "c", "DE89370400440532013000", "d", "DE02100100100006820101"],
  ])("nach $error hält nur dieses Konto an, der nächste Abruf holt den ganzen Zeitraum", async (antwort, uid, iban, anderes, andereIban) => {
    const id = await verbinden({ [uid]: iban, [anderes]: andereIban });
    fehler[uid] = [antwort];

    const erster = await bank.syncConnection(ACTOR, id, HEUTE);
    expect(abrufe).toEqual([`${uid} ab ${JAHRESBEGINN}`, `${anderes} ab ${JAHRESBEGINN}`]);
    expect(erster).toMatchObject({ added: 1, error: `${uid}: Abruf fehlgeschlagen: ${MELDUNG[antwort.error]}` });
    expect(await abrufstand(id)).toEqual([null, HEUTE]);

    abrufe.length = 0;
    expect(await bank.syncConnection(ACTOR, id, HEUTE)).toMatchObject({ added: 1, error: null });
    expect(abrufe[0]).toBe(`${uid} ab ${JAHRESBEGINN}`);
    expect(await abrufstand(id)).toEqual([HEUTE, HEUTE]);
  });

  async function letzterAbruf(id: string): Promise<string | null> {
    const [verbindung] = await sql`select last_sync_at from bank_connections where id = ${id}`;
    return verbindung!.last_sync_at;
  }

  it("holt nach einem Ausfall beim ersten Abruf schon beim nächsten planmäßigen Lauf nach, danach erst am nächsten Tag", async () => {
    const id = await verbinden({ n: "DE02100500000054540402" });
    fehler.n = [BANK_ANTWORTET_NICHT, BANK_ANTWORTET_NICHT, BANK_ANTWORTET_NICHT];
    const planmaessig = async (uhrzeit: string) => {
      abrufe.length = 0;
      await bank.runDueBankSyncs(new Date(uhrzeit));
      return abrufe.filter((a) => a.startsWith("n "));
    };

    await bank.syncConnection(ACTOR, id, HEUTE);
    expect(await planmaessig(`${HEUTE}T12:00:00Z`)).toEqual([`n ab ${JAHRESBEGINN}`]);
    // Auch ein weiterer Versuch von Hand verkürzt die Wartezeit nicht
    await bank.syncConnection(ACTOR, id, HEUTE);
    expect(await planmaessig(`${HEUTE}T13:00:00Z`)).toEqual([]);
    expect(await planmaessig("2026-10-21T09:00:00Z")).toEqual([`n ab ${JAHRESBEGINN}`]);
    expect(await abrufstand(id)).toEqual(["2026-10-21"]);
  });

  it("scheitert der erste Abruf nur bei einem von zwei Konten, bleibt der nächste planmäßige Lauf fällig", async () => {
    const id = await verbinden({ u: "DE11010020030000000114", v: "DE14100100109876543210" });
    fehler.v = [BANK_ANTWORTET_NICHT];

    await bank.syncConnection(ACTOR, id, HEUTE);
    expect(await abrufstand(id)).toEqual([HEUTE, null]);
    expect(await letzterAbruf(id)).toBeNull();
  });

  it("scheitert der erste Abruf eines über „Konten wählen“ dazugekommenen Kontos, gilt der Zeitpunkt des vorigen Abrufs nicht mehr", async () => {
    const konten = { x: "DE15010020030000000139", y: "DE18201306001000000001" };
    const id = await verbinden({ x: konten.x });
    const freigegeben = Object.entries(konten).map(([uid, iban]) => ({ uid, iban, label: uid, identificationHash: `hash-${uid}` }));
    await sql`update bank_connections set released_accounts = ${JSON.stringify(freigegeben)}::jsonb where id = ${id}`;
    await bank.syncConnection(ACTOR, id, HEUTE);
    expect(await letzterAbruf(id)).not.toBeNull();

    fehler.y = [BANK_ANTWORTET_NICHT];
    expect((await bank.chooseConnectionAccounts(ACTOR, id, ["x", "y"])).message).toContain(MELDUNG.ASPSP_TIMEOUT);
    expect(await letzterAbruf(id)).toBeNull();
  });

  it.each([
    [
      { code: 429, error: "ASPSP_RATE_LIMIT_EXCEEDED", message: "Rate limit exceeded" },
      "Die Bank erlaubt gerade keine weiteren Abrufe (HTTP 429). Versuche es in etwa sechs Stunden noch einmal.",
      "aktiv",
      "o",
      "DE02200505501015871393",
      "p",
      "DE02300209000106531065",
    ],
    [
      { code: 403, error: "REVOKED_SESSION", message: "Session is revoked" },
      `Die Zustimmung bei der Bank gilt nicht mehr (HTTP 403). ${NEU_ANMELDEN}`,
      "abgelaufen",
      "q",
      "DE02370501980001802057",
      "r",
      "DE04010020030000000143",
    ],
    // Kennt Haben den Grund, vermutet es keinen zweiten; neu anmelden muss man sich trotzdem, denn die Verbindung ruht
    [
      { code: 403, error: "ASPSP_PSU_ACTION_REQUIRED", message: "PSU action is required to proceed" },
      `Die Bank verlangt erst etwas von dir (HTTP 403). Sieh im Online-Banking nach, was offen ist. ${NEU_ANMELDEN}`,
      "abgelaufen",
      "af",
      "DE33500105175407324935",
      "ag",
      "DE06500105175407324936",
    ],
    [
      { code: 401, error: "UNAUTHORIZED_ACCESS", message: "Unauthorized access" },
      `Enable Banking lehnt den Zugang ab (HTTP 401, UNAUTHORIZED_ACCESS). Die Zustimmung ist vermutlich abgelaufen oder widerrufen. ${NEU_ANMELDEN}`,
      "abgelaufen",
      "ad",
      "DE87500105175407324933",
      "ae",
      "DE60500105175407324934",
    ],
    [
      { code: 403, message: "Forbidden" },
      `Enable Banking lehnt den Zugang ab (HTTP 403). Die Zustimmung ist vermutlich abgelaufen oder widerrufen. ${NEU_ANMELDEN}`,
      "abgelaufen",
      "ak",
      "DE92500105175407324940",
      "al",
      "DE65500105175407324941",
    ],
    [
      { code: 0, message: "fetch failed" },
      "Enable Banking nicht erreichbar: fetch failed.",
      "aktiv",
      "s",
      "DE05010020030000000125",
      "t",
      "DE06000000000000987321",
    ],
  ])(
    "$code beendet den Abruf der ganzen Verbindung und meldet den Grund in Klartext",
    async (antwort: Fehler, meldung, status, uid, iban, anderes, andereIban) => {
      const id = await verbinden({ [uid]: iban, [anderes]: andereIban });
      // Auch jede Wiederholung des Clients scheitert
      fehler[uid] = Array<Fehler>(10).fill(antwort);

      expect(await bank.syncConnection(ACTOR, id, HEUTE)).toMatchObject({ added: 0, konflikt: false, error: `Abruf fehlgeschlagen: ${meldung}` });
      expect((await sql`select status from bank_connections where id = ${id}`)[0]!.status).toBe(status);
      expect(new Set(abrufe)).toEqual(new Set([`${uid} ab ${JAHRESBEGINN}`]));
      expect(await abrufstand(id)).toEqual([null, null]);
    },
  );

  // Den Status zum Code nennt die Doku nicht, gemeldet ist 422
  it.each([
    [422, "e", "DE75512108001245126199"],
    [400, "z", "DE21500500009876543210"],
  ])("lehnt die Bank den Zeitraum mit %i ab, holt der erste Abruf die letzten 89 Tage und vermerkt das", async (code, uid, iban) => {
    const id = await verbinden({ [uid]: iban });
    fehler[uid] = [{ ...ZEITRAUM_ABGELEHNT, code }];

    expect(await bank.syncConnection(ACTOR, id, HEUTE)).toMatchObject({ added: 0, error: null });
    expect(abrufe).toEqual([`${uid} ab ${JAHRESBEGINN}`, `${uid} ab ${RUECKFALL}`]);
    expect(await abrufstand(id)).toEqual([HEUTE]);
    expect(await hinweise(id)).toEqual({ importe: [GEKUERZT], laeufe: [GEKUERZT] });
  });

  it.each([
    [
      "HTTP 422, WRONG_REQUEST_PARAMETERS",
      { code: 422, error: "WRONG_REQUEST_PARAMETERS", message: "Wrong request parameters provided" },
      "aa",
      "DE72300209000106531066",
    ],
    // `error` ist laut API-Referenz (ErrorResponse) keine Pflicht
    ["HTTP 422", { code: 422, message: "Unprocessable Entity" }, "ac", "DE17500105175407324932"],
  ])("kürzt nicht bei einem anderen 422 (%s): Das Konto hält mit Fehler an", async (grund, antwort, uid, iban) => {
    const id = await verbinden({ [uid]: iban });
    fehler[uid] = [antwort];

    expect((await bank.syncConnection(ACTOR, id, HEUTE)).error).toBe(`${uid}: Abruf fehlgeschlagen: Enable Banking hat die Anfrage abgelehnt (${grund}).`);
    expect(abrufe).toEqual([`${uid} ab ${JAHRESBEGINN}`]);
    expect(await abrufstand(id)).toEqual([null]);
  });

  it("vermerkt den kürzeren Abruf auch, wenn die Bank den Zeitraum erst nach einem Ausfall ablehnt", async () => {
    const id = await verbinden({ i: "DE71010020030000000101" });
    fehler.i = [BANK_ANTWORTET_NICHT, ZEITRAUM_ABGELEHNT];

    expect((await bank.syncConnection(ACTOR, id, HEUTE)).error).toContain(MELDUNG.ASPSP_TIMEOUT);
    expect((await bank.syncConnection(ACTOR, id, HEUTE)).error).toBeNull();
    expect(await hinweise(id)).toEqual({ importe: [GEKUERZT], laeufe: [expect.stringContaining(MELDUNG.ASPSP_TIMEOUT!), GEKUERZT] });
  });

  it.each([
    [BANK_ANTWORTET_NICHT, "f", "DE44500105175407324931", "j", "DE92760700120750007700"],
    [ZEITRAUM_ABGELEHNT, "k", "DE17123456780004711000", "l", "DE36000000000000000000"],
  ])("scheitert auch der kürzere Abruf mit $error, hält nur dieses Konto an", async (antwort, uid, iban, anderes, andereIban) => {
    const id = await verbinden({ [uid]: iban, [anderes]: andereIban });
    fehler[uid] = [ZEITRAUM_ABGELEHNT, antwort];

    expect((await bank.syncConnection(ACTOR, id, HEUTE)).error).toBe(`${uid}: Abruf fehlgeschlagen: ${MELDUNG[antwort.error]}`);
    expect(await abrufstand(id)).toEqual([null, HEUTE]);
  });

  it("trennt die Meldungen zweier Konten mit Punkt", async () => {
    const id = await verbinden({ ah: "DE76500105175407324937", ai: "DE49500105175407324938" });
    fehler.ah = [BANK_ANTWORTET_NICHT];
    fehler.ai = [FEHLER_DER_BANK];

    expect((await bank.syncConnection(ACTOR, id, HEUTE)).error).toBe(
      `ah: Abruf fehlgeschlagen: ${MELDUNG.ASPSP_TIMEOUT} ai: Abruf fehlgeschlagen: ${MELDUNG.ASPSP_ERROR}`,
    );
  });

  it("nennt den Grund auch, wenn nur die Kennung des Kontos fehlt", async () => {
    const id = await verbinden({ aj: "DE22500105175407324939" });
    await sql`update bank_connections set accounts = accounts #- '{0,identificationHash}' where id = ${id}`;

    expect((await bank.syncConnection(ACTOR, id, HEUTE)).error).toBe(
      `aj: Nichts gespeichert, weil die Kennung des Kontos bei der Bank nicht abrufbar war: ${MELDUNG.ASPSP_TIMEOUT}`,
    );
  });

  it("meldet den Wortlaut der Bank nicht, auch keinen sehr langen", async () => {
    const id = await verbinden({ m: "DE88500700100175526303" });
    fehler.m = [{ ...FEHLER_DER_BANK, message: "x".repeat(100_000) }];

    expect((await bank.syncConnection(ACTOR, id, HEUTE)).error).toBe(`m: Abruf fehlgeschlagen: ${MELDUNG.ASPSP_ERROR}`);
  });

  it.each([
    [BANK_ANTWORTET_NICHT, "g", "DE02500105170137075030"],
    [ZEITRAUM_ABGELEHNT, "h", "DE60123456780012345678"],
  ])("ein Folgeabruf mit $error behält den Abrufstand", async (antwort, uid, iban) => {
    const id = await verbinden({ [uid]: iban }, "2026-10-10");
    fehler[uid] = [antwort];

    expect((await bank.syncConnection(ACTOR, id, HEUTE)).error).toContain(MELDUNG[antwort.error]);
    expect(abrufe).toEqual([`${uid} ab 2026-10-03`]);
    expect(await abrufstand(id)).toEqual(["2026-10-10"]);
    // Dann gilt die Wartezeit des Zeitplans
    expect(await letzterAbruf(id)).not.toBeNull();
  });
});
