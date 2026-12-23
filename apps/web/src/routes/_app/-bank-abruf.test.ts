import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * useKontoAbruf über einen ganzen Durchgang von „Alle abrufen“ (#3863): React läuft echt, `bank` spielt den Server.
 */
type Konto = { iban: string; name: string; ohneAbruf: boolean };
type Conn = { id: string; bankName: string; lastSyncAt: string | null; accounts: Konto[] };
const bank = vi.hoisted(() => ({
  fints: [] as unknown[],
  eb: [] as unknown[],
  psp: [] as unknown[],
  neuLaden: () => {},
  sync: (async () => {}) as unknown as (id: string) => Promise<unknown>,
  ebSync: (async () => ({ added: 0, gaps: [], error: null })) as (id: string) => Promise<unknown>,
  verworfen: [] as string[],
  aufrufe: [] as string[],
}));
vi.mock("@tanstack/react-router", () => ({
  Link: () => null,
  getRouteApi: () => ({ useRouteContext: () => "2026-12-23" }),
  useNavigate: () => () => {},
  useRouter: () => ({ invalidate: async () => bank.neuLaden() }),
}));
vi.mock("@tanstack/react-start", () => {
  const kette: unknown = new Proxy(() => kette, { get: () => kette, apply: () => kette });
  return { createServerFn: kette, createMiddleware: kette, useServerFn: (f: unknown) => f };
});
vi.mock("../../server/functions/fints.ts", () => ({
  syncFints: ({ data }: { data: string }) => {
    bank.aufrufe.push(`fints ${data}`);
    return bank.sync(data);
  },
  cancelFints: async ({ data }: { data: string }) => void bank.verworfen.push(data),
  connectFints: async () => ({}),
  continueFints: async () => ({}),
  disconnectFints: async () => ({ ok: true }),
}));
vi.mock("../../server/functions/bank.ts", () => ({
  syncBankConnection: ({ data }: { data: string }) => {
    bank.aufrufe.push(`eb ${data}`);
    return bank.ebSync(data);
  },
  connectBank: async () => ({}),
  disconnectBank: async () => ({}),
  getEnableBanks: async () => [],
}));
const platzhalter = {
  DATABASE_URL: "postgres://unused@localhost/unused",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3000",
  HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
};
for (const [name, wert] of Object.entries(platzhalter)) process.env[name] ??= wert;
const { useFintsZustand } = await import("../../components/FintsAbruf.tsx");
const { KontoHinweis, useKontoAbruf } = await import("./-bank-abruf.tsx");

const document = { activeElement: null, addEventListener: () => {}, removeEventListener: () => {} };
vi.stubGlobal("document", document);
vi.stubGlobal("window", { event: undefined, document, addEventListener: () => {}, removeEventListener: () => {} });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const container = () =>
  ({
    nodeType: 1,
    nodeName: "DIV",
    tagName: "DIV",
    namespaceURI: "http://www.w3.org/1999/xhtml",
    addEventListener: () => {},
    removeEventListener: () => {},
    ownerDocument: { addEventListener: () => {}, removeEventListener: () => {} },
  }) as unknown as HTMLElement;

let abruf: ReturnType<typeof useKontoAbruf>;
let zustand: ReturnType<typeof useFintsZustand>;
function Probe({ data }: { data: unknown }) {
  zustand = useFintsZustand();
  abruf = useKontoAbruf(data as never, { fintsZustand: zustand, connecting: false, setConnecting: () => {}, result: null, wahl: null, von: "/bank" });
  return null;
}

const verbindung = (id: string, bankName: string, lastSyncAt: string | null, iban: string, ohneAbruf = false): Conn => ({
  id,
  bankName,
  lastSyncAt,
  accounts: [{ iban, name: `${bankName} Girokonto`, ohneAbruf }],
});
const daten = () => ({
  sync: { configured: true, callbackUrl: "", connections: [...bank.eb], konflikte: [] },
  fints: { configured: true, connections: (bank.fints as Conn[]).map((c) => ({ ...c })) },
  zahlungsdienstleister: { verbindungen: [...bank.psp], anbieter: [] },
});
const setze = (id: string, lastSyncAt: string) => {
  bank.fints = (bank.fints as Conn[]).map((c) => (c.id === id ? { ...c, lastSyncAt } : c));
};
const tan = (vorgang: string) => ({ art: "tan", vorgang, text: "TAN bitte", entkoppelt: false });
const fertig = (name: string) => ({ art: "fertig", ok: true, meldung: `${name}, 0 neue Umsätze.`, hinweise: [], neu: 0 });
const zeige = () =>
  renderToStaticMarkup(createElement("div", null, abruf.bereich))
    .replace(/<[^>]+>/g, "|")
    .replace(/\|+/g, "|");

const GESTERN = "2026-12-22T06:00:00.000Z";
const NACHTS = "2026-12-23T02:00:00.000Z";
const JETZT = "2026-12-23T08:00:00.000Z";

type Formular = { onSchritt: (s: unknown) => Promise<void>; onAbbrechen: () => void };
/** Die Bank bekommt die TAN: wie SchrittForm nach continueFints ruft das Formular onSchritt */
function schrittFormular(): Formular {
  const suche = (n: unknown): Formular | null => {
    if (Array.isArray(n)) return n.map(suche).find(Boolean) ?? null;
    if (!n || typeof n !== "object") return null;
    const p = (n as { props?: Record<string, unknown> }).props;
    if (!p) return null;
    if (p.schritt && p.onSchritt) return p as never;
    return suche(p.children);
  };
  const f = suche(abruf.bereich);
  if (!f) throw new Error("Kein Schritt der Bank offen");
  return f;
}

let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  bank.eb = [];
  bank.psp = [];
  bank.verworfen = [];
  bank.aufrufe = [];
  bank.fints = [verbindung("z", "Zweitbank", GESTERN, "DE39500105175407324924"), verbindung("t", "Testbank", GESTERN, "DE02120300000000202051")];
  bank.neuLaden = () => root.render(createElement(Probe, { data: daten() }));
  root = createRoot(container());
  await act(async () => bank.neuLaden());
});
afterEach(async () => act(async () => root.unmount()));

const ALT = verbindung("a", "Altbank", GESTERN, "DE75512108001245126199");

const nachFreigabe = async () => {
  setze("z", JETZT);
  await act(async () => schrittFormular().onSchritt(fertig("Zweitbank")));
};

describe("Welche Banken nach „Alle abrufen“ fehlen (#3863)", () => {
  it("nach der Freigabe die, die der Durchgang nicht mehr gefragt hat", async () => {
    bank.sync = async (id) => (id === "z" ? tan("v1") : fertig("Testbank"));
    await act(async () => abruf.alleAbrufen());
    expect(bank.aufrufe).toEqual(["fints z"]);
    await nachFreigabe();
    expect(zeige()).toContain("|Zweitbank, 0 neue Umsätze.|Testbank noch nicht abgerufen. Hole sie mit „Jetzt abrufen“.|");
  });

  it("auch wenn der Abruf im Hintergrund sie geholt hat, seit die Seite offen ist", async () => {
    // Nachts lief der tägliche Abruf; die Seite steht seit gestern offen und lädt erst nach der Freigabe neu
    setze("z", NACHTS);
    setze("t", NACHTS);
    bank.sync = async (id) => (id === "z" ? tan("v1") : fertig("Testbank"));
    await act(async () => abruf.alleAbrufen());
    await nachFreigabe();
    expect(zeige()).toContain("Testbank noch nicht abgerufen.");
  });

  it("keine, deren Konten alle ausgeschlossen oder stillgelegt sind", async () => {
    bank.fints = [...(bank.fints as Conn[]), verbindung("a", "Altbank", GESTERN, "DE75512108001245126199", true)];
    await act(async () => bank.neuLaden());
    bank.sync = async () => tan("v1");
    await act(async () => abruf.alleAbrufen());
    await nachFreigabe();
    expect(zeige()).toContain("|Testbank noch nicht abgerufen.");
  });

  it("keine mit Fehler: an ihr steht „Fehlgeschlagen“, und eine abgelehnte PIN noch einmal zu schicken, kann den Zugang sperren", async () => {
    bank.fints = [ALT, ...(bank.fints as Conn[])];
    await act(async () => bank.neuLaden());
    bank.sync = async (id) => (id === "z" ? tan("v1") : { ...fertig(""), ok: false, meldung: "Abruf fehlgeschlagen: PIN ungültig. (9942)" });
    await act(async () => abruf.alleAbrufen());
    expect(bank.aufrufe).toEqual(["fints a", "fints z"]);
    await nachFreigabe();
    expect(zeige()).toContain("|Testbank noch nicht abgerufen.");
  });

  it("eine Bank fällt weg, sobald sie mit „Jetzt abrufen“ oder über „Zugang ändern“ geholt ist", async () => {
    bank.sync = async () => tan("v1");
    await act(async () => abruf.alleAbrufen());
    await act(async () => schrittFormular().onAbbrechen());
    expect(zeige()).toContain("Zweitbank und Testbank noch nicht abgerufen.");
    bank.sync = async () => fertig("Zweitbank");
    await act(async () => abruf.abrufen({ art: "fints", verbindungId: "z" }));
    expect(zeige()).toContain("|Testbank noch nicht abgerufen.");
    await act(async () => abruf.zugangAendern({ art: "fints", verbindungId: "t" }));
    await act(async () => zustand.setOffen({ fuer: "neu", schritt: tan("v2") as never }));
    await act(async () => schrittFormular().onSchritt(fertig("Testbank verbunden")));
    expect(zeige()).toContain("Testbank verbunden");
    expect(zeige()).not.toContain("noch nicht abgerufen");
  });
});

describe("Zustand über den ganzen Durchgang (#3863)", () => {
  const fints = { art: "fints", verbindungId: "t" } as const;

  it("sperrt FinTS schon während Enable Banking und gibt es danach wieder frei, auch nach einem Fehler", async () => {
    bank.eb = [{ id: "e", aspspName: "Nordbank", psuType: "business", status: "aktiv", accounts: [] }];
    await act(async () => bank.neuLaden());
    const nordbank = { abbrechen: (_grund: Error) => {} };
    bank.ebSync = () =>
      new Promise((_, ablehnen) => {
        nordbank.abbrechen = ablehnen;
      });
    bank.sync = async (id) => {
      if (id === "z") throw new Error("Netz weg");
      return fertig("Testbank");
    };
    const lauf: Promise<void>[] = [];
    await act(async () => {
      lauf.push(abruf.alleAbrufen());
    });
    expect(bank.aufrufe).toEqual(["eb e"]);
    expect(abruf.abrufbar(fints)).toEqual({
      geht: false,
      grund: expect.objectContaining({ text: "„Trennen“, „Zugang ändern“ und „Jetzt abrufen“ gehen wieder, sobald „Alle abrufen“ fertig ist." }),
    });
    expect(abruf.zugangGesperrt(fints)).toBe(true);
    expect(abruf.alleGesperrt).toBe(true);
    await act(async () => {
      nordbank.abbrechen(new Error("Netz weg"));
      await lauf[0];
    });
    expect(bank.aufrufe).toEqual(["eb e", "fints z", "fints t"]);
    expect(abruf.abrufbar(fints)).toEqual({ geht: true, grund: null });
    expect(abruf.zugangGesperrt(fints)).toBe(false);
    expect(abruf.alleGesperrt).toBe(false);
  });

  it("nennt eine im selben Durchgang schon geholte Bank nicht", async () => {
    bank.fints = [ALT, ...(bank.fints as Conn[])];
    await act(async () => bank.neuLaden());
    bank.sync = async (id) => {
      if (id === "z") return tan("v1");
      setze(id, JETZT);
      return fertig(id);
    };
    await act(async () => abruf.alleAbrufen());
    expect(zeige()).not.toContain("noch nicht abgerufen");
    await act(async () => schrittFormular().onAbbrechen());
    expect(zeige()).toContain("|Zweitbank und Testbank noch nicht abgerufen. Hole sie mit „Jetzt abrufen“.|");
  });

  it("schweigt bei offenem Formular, weil „Jetzt abrufen“ dann gesperrt ist, und steht danach wieder da", async () => {
    bank.sync = async () => tan("v1");
    await act(async () => abruf.alleAbrufen());
    await act(async () => schrittFormular().onAbbrechen());
    expect(zeige()).toContain("noch nicht abgerufen");
    await act(async () => abruf.zugangAendern(fints));
    expect(abruf.alleGesperrt).toBe(true);
    expect(abruf.alleGrund?.text).toBe("„Alle abrufen“ geht wieder, sobald das Verbinden über FinTS fertig oder abgebrochen ist.");
    expect(zeige()).not.toContain("noch nicht abgerufen");
    await act(async () => zustand.setVerbinden(false));
    expect(zeige()).toContain("Zweitbank und Testbank noch nicht abgerufen");
  });

  it("nennt nach einem neuen Durchgang ohne Anhalten niemanden mehr aus dem vorigen", async () => {
    bank.sync = async () => tan("v1");
    await act(async () => abruf.alleAbrufen());
    await act(async () => schrittFormular().onAbbrechen());
    expect(zeige()).toContain("noch nicht abgerufen");
    bank.sync = async (id) => {
      if (id === "z") throw new Error("Netz weg");
      return { ...fertig(""), ok: false, meldung: "Abruf fehlgeschlagen: Bank nicht erreichbar." };
    };
    await act(async () => abruf.alleAbrufen());
    expect(zeige()).toContain("Bank nicht erreichbar.");
    expect(zeige()).not.toContain("noch nicht abgerufen");
  });

  it("der gesperrte Knopf im Hinweis zum Konto zeigt auf den Grund im Seitenkopf", async () => {
    const status = { text: "Fehlgeschlagen", tone: "danger", emphasis: "urgent", detail: null };
    const karte = { id: "k", name: "Testbank Girokonto", status, zugang: fints, fehler: null } as never;
    const html = () =>
      renderToStaticMarkup(createElement(KontoHinweis, { karte, alle: null, data: daten() as never, abruf, dateiFuer: () => {}, zuVerbindungen: () => {} }));
    expect(html()).not.toContain("disabled");
    await act(async () => zustand.setAlleLaeuft(true));
    const id = abruf.abrufbar(fints).grund?.id;
    expect(id).toBeTruthy();
    expect(html()).toMatch(/<button[^>]*disabled=""/);
    expect(html()).toContain(`aria-describedby="${id}"`);
  });
});
