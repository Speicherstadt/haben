/*
 * Angriffstests zu den DATEV-Personenkonten im Kontaktformular (#1439), aus der unabhängigen Sicherheitsprüfung.
 *
 * Die drei Server Functions laufen mit der echten Middleware (authMiddleware) und der echten Sitzungsprüfung; ersetzt ist
 * nur die HTTP-Hülle von TanStack Start (createServerFn, Kopfzeilen der Anfrage).
 */
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../test-db.ts";

const anfrage = vi.hoisted(() => ({ headers: new Headers(), status: 200, sitzung: undefined as unknown }));

vi.mock("@tanstack/react-start/server", async (original) => ({
  ...(await original<object>()),
  getRequestHeaders: () => anfrage.headers,
  setResponseHeader: () => {},
  setResponseStatus: (status: number) => {
    anfrage.status = status;
  },
}));

/* createServerFn ohne Compiler: Middleware, dann Validator, dann Handler, wie auf dem Server */
type Weiter = (options: { context: unknown }) => unknown;
type Schicht = { options: { server: (options: { next: Weiter }) => Promise<unknown> } };
type Aufruf = (arg?: { data?: unknown }) => Promise<unknown>;

vi.mock("@tanstack/react-start", async (original) => ({
  ...(await original<object>()),
  createServerFn: () => {
    let schicht: Schicht;
    let pruefen: { parse: (data: unknown) => unknown } | undefined;
    const kette = {
      middleware: ([erste]: Schicht[]) => {
        schicht = erste!;
        return kette;
      },
      validator: (validator: typeof pruefen) => {
        pruefen = validator;
        return kette;
      },
      handler:
        (handler: (options: { data: unknown; context: unknown }) => unknown): Aufruf =>
        (arg = {}) =>
          schicht.options.server({ next: ({ context }) => handler({ data: pruefen ? pruefen.parse(arg.data) : arg.data, context }) }),
    };
    return kette;
  },
}));

/* sessionUser bleibt echt, außer ein Test gibt eine Sitzung vor (anfrage.sitzung) */
vi.mock("../rollen.ts", async (original) => {
  const echt = await original<typeof import("../rollen.ts")>();
  return {
    ...echt,
    sessionUser: async (headers: Headers) => (anfrage.sitzung === undefined ? echt.sessionUser(headers) : anfrage.sitzung),
  };
});

describe.skipIf(!testDatabaseUrl)("Angriffe auf die DATEV-Personenkonten im Kontaktformular (#1439)", () => {
  let sql: postgres.Sql;
  let fns: Record<"saveContact" | "getNaechstePersonenkonten" | "getPersonenkontoInhaber", Aufruf>;
  let contacts: typeof import("../modules/stammdaten/contacts.ts");
  let csv: typeof import("../modules/stammdaten/csv-import.ts");
  let db: typeof import("../db/index.ts");
  let api: typeof import("../modules/api/index.ts");
  let mcp: typeof import("../modules/mcp/index.ts");
  let mcpServer: typeof import("../modules/mcp/server.ts");
  const inhaber = { id: "inhaber", role: "inhaber", name: "Inhaber", email: "inhaber@example.de" };
  const stb = { id: "stb", role: "steuerberatung", name: "Kanzlei", email: "stb@example.de" };

  const input = (name: string, extra: Record<string, unknown> = {}) => ({
    kundennummer: "",
    name,
    strasse: "",
    plz: "",
    ort: "",
    land: "DE",
    email: "",
    ustId: "",
    iban: "",
    leitwegId: "",
    defaultFormat: null,
    isCustomer: false,
    isSupplier: true,
    ...extra,
  });
  const speichern = (name: string, extra: Record<string, unknown> = {}, personenkonten: string[] = ["kreditor"], id: string | null = null) =>
    fns.saveContact({ data: { id, contact: input(name, extra), personenkonten } });
  const nummern = async () =>
    (await sql<{ name: string; kreditor_nr: number | null }[]>`select name, kreditor_nr from contacts order by kreditor_nr, name`).map((r) => [
      r.name,
      r.kreditor_nr,
    ]);
  const doppelte = async () => (await sql`select kreditor_nr from contacts where kreditor_nr is not null group by 1 having count(*) > 1`).length;
  const alleDrei = () => [
    () => fns.getNaechstePersonenkonten(),
    () => fns.getPersonenkontoInhaber({ data: { rolle: "kreditor", nummer: 70000 } }),
    () => speichern("Eindringling GmbH"),
  ];
  async function rest(token: string, method: string, path: string, body?: object) {
    const antwort = await api.handleApiRequest(
      new Request(`http://localhost:3000/api/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    return { status: antwort.status, text: await antwort.text() };
  }
  const neuesToken = async (scopes: import("../modules/mcp/index.ts").TokenScope[]) => {
    await mcp.setMcpEnabled(inhaber.id, true);
    return (await mcp.createMcpToken({ name: scopes.join(), days: 30, scopes }, new Date(), inhaber.id)).token;
  };

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${inhaber.id}, 'Inhaber', ${inhaber.email}, 'inhaber')`;
    fns = (await import("./contacts.ts")) as unknown as typeof fns;
    contacts = await import("../modules/stammdaten/contacts.ts");
    csv = await import("../modules/stammdaten/csv-import.ts");
    db = await import("../db/index.ts");
    api = await import("../modules/api/index.ts");
    mcp = await import("../modules/mcp/index.ts");
    mcpServer = await import("../modules/mcp/server.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    anfrage.headers = new Headers();
    anfrage.sitzung = inhaber;
    anfrage.status = 200;
    mcpServer.resetRateLimitForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, datev_personenkonten, reserved_ledger_accounts, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name) values (1, 'Testfirma')`;
  });

  describe("wer darf", () => {
    it("lehnt alle drei ohne Sitzung ab und schreibt nichts", async () => {
      anfrage.sitzung = undefined; // echte Sitzungsprüfung, keine Cookies
      for (const aufruf of alleDrei()) {
        await expect(aufruf()).rejects.toThrow("Nicht angemeldet");
        expect(anfrage.status).toBe(401);
      }
      expect(await nummern()).toEqual([]);
    });

    it("lehnt ein gültiges API-Token mit kontakte:schreiben an den Server Functions ab (nur Sitzung)", async () => {
      const token = await neuesToken(["kontakte:schreiben"]);
      anfrage.sitzung = undefined;
      anfrage.headers = new Headers({ authorization: `Bearer ${token}` });
      for (const aufruf of alleDrei()) await expect(aufruf()).rejects.toThrow("Nicht angemeldet");
      expect(await nummern()).toEqual([]);
    });

    it("lehnt die Steuerberatung bei allen drei mit 403 ab: kein Name, keine ID, keine verbrannte Nummer", async () => {
      await contacts.createContact(inhaber.id, input("Geheim GmbH", { kreditorNr: 70000 }));
      anfrage.sitzung = stb;
      for (const aufruf of alleDrei()) {
        const fehler = await aufruf().then(
          () => null,
          (e: Error) => e.message,
        );
        expect(fehler).toContain("Das darf nur der Inhaber");
        expect(fehler).not.toContain("Geheim");
        expect(anfrage.status).toBe(403);
      }
      expect(await nummern()).toEqual([["Geheim GmbH", 70000]]);
    });

    it("lässt die REST-API keine Nummer anfordern und nennt ohne Kontakt-Recht keinen Namen", async () => {
      await contacts.createContact(inhaber.id, input("Geheim GmbH", { kreditorNr: 70000 }));
      const fremd = await neuesToken(["belege:anlegen"]);
      const versuch = await rest(fremd, "POST", "/kontakte", { name: "Probe", isSupplier: true, kreditorNr: 70000 });
      expect(versuch.status).toBe(403);
      expect(versuch.text).not.toContain("Geheim");
      const darf = await neuesToken(["kontakte:schreiben"]);
      // Das fremde Feld wird übergangen oder abgelehnt, vergeben wird nichts
      await rest(darf, "POST", "/kontakte", { name: "Schleicher GmbH", isSupplier: true, personenkonten: ["kreditor"] });
      expect((await sql`select count(*)::int n from contacts where name = 'Schleicher GmbH' and kreditor_nr is not null`)[0]!.n).toBe(0);
    });
  });

  describe("Nummernkreis", () => {
    it("lässt sich mit der höchsten Nummer von Hand nicht leeren: danach folgt die erste freie", async () => {
      await speichern("Ende GmbH", { kreditorNr: 99999 }, []);
      await speichern("Danach GmbH");
      expect((await nummern()).find(([name]) => name === "Danach GmbH")![1]).toBe(70000);
    });

    it("verbraucht bei einem abgelehnten Speichern keine Nummer", async () => {
      await expect(speichern("Kaputt GmbH", { iban: "DE00000000000000000000" })).rejects.toThrow();
      await expect(speichern("Doppelt GmbH", { bankverbindungId: "00000000-0000-4000-8000-000000000000" })).rejects.toThrow();
      await speichern("Erster GmbH");
      expect(await nummern()).toEqual([["Erster GmbH", 70000]]);
    });

    it("gibt demselben Kontakt bei doppeltem Absenden nur eine Nummer", async () => {
      const { id } = (await speichern("Zwei Klicks GmbH", {}, [])) as { id: string };
      await Promise.all(Array.from({ length: 6 }, () => speichern("Zwei Klicks GmbH", {}, ["kreditor"], id)));
      expect(await nummern()).toEqual([["Zwei Klicks GmbH", 70000]]);
      expect((await sql`select count(distinct data->>'kreditor_nr')::int n from contact_versions where data->>'kreditor_nr' is not null`)[0]!.n).toBe(1);
    });
  });

  describe("Wettlauf und Sperre", () => {
    it("vergibt neben REST-API und CSV-Weg keine Nummer doppelt", async () => {
      const token = await neuesToken(["kontakte:schreiben"]);
      const ergebnisse = await Promise.allSettled([
        ...Array.from({ length: 8 }, (_, i) => speichern(`Formular ${i}`)),
        ...[70000, 70001, 70002].map((nr) => rest(token, "POST", "/kontakte", { name: `API ${nr}`, isSupplier: true, kreditorNr: nr })),
        db.db.transaction((tx) => csv.insertImportedContacts(tx, [input("CSV 70003", { kreditorNr: 70003 }) as never])),
      ]);
      expect(await doppelte()).toBe(0);
      // Das Formular mit „Nummer vergeben“ scheitert dabei nie: es weicht auf die nächste freie aus
      expect(ergebnisse.slice(0, 8).map((e) => e.status)).toEqual(Array(8).fill("fulfilled"));
    });

    it("lässt den Vorschlag auch bei gehaltener Sperre durch; das Speichern wartet und läuft danach", async () => {
      let frei!: () => void;
      const halten = new Promise<void>((r) => (frei = r));
      let gesperrt!: () => void;
      const steht = new Promise<void>((r) => (gesperrt = r));
      const sperre = sql.begin(async (tx) => {
        await tx`select id from company where id = 1 for update`;
        gesperrt();
        await halten;
      });
      await steht;
      await expect(fns.getNaechstePersonenkonten()).resolves.toEqual({ debitor: 10000, kreditor: 70000 });
      let fertig = false;
      const warten = speichern("Wartet GmbH").then(() => (fertig = true));
      await new Promise((r) => setTimeout(r, 500));
      expect(fertig).toBe(false);
      frei();
      await sperre;
      await warten;
      expect(await nummern()).toEqual([["Wartet GmbH", 70000]]);
    });
  });

  describe("Eingaben und Protokoll", () => {
    it.each(["70000", "７００００", -70000, 70000.5, 1e308, Number.NaN, 100000, 9999])("nimmt %s nicht als Kreditor an", async (wert) => {
      await expect(speichern("Eingabe GmbH", { kreditorNr: wert }, [])).rejects.toThrow();
      expect(await nummern()).toEqual([]);
    });

    it("nimmt höchstens zwei bekannte Rollen an", async () => {
      await expect(speichern("A", {}, ["kreditor", "debitor", "kreditor"])).rejects.toThrow();
      await expect(speichern("B", {}, ["admin"])).rejects.toThrow();
      expect(await nummern()).toEqual([]);
    });

    it("schreibt die vergebene Nummer mit dem Konto, das gespeichert hat, ins Änderungsprotokoll", async () => {
      await speichern("Protokoll GmbH");
      const [zeile] = await sql`select actor, action, new_value->>'kreditor_nr' as nr from audit_log
        where table_name = 'contacts' and new_value->>'name' = 'Protokoll GmbH'`;
      expect(zeile).toEqual({ actor: inhaber.id, action: "INSERT", nr: "70000" });
    });
  });
});
