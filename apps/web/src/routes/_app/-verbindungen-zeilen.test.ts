import { describe, expect, it, vi } from "vitest";

// Die Server-Funktionen brauchen die Umgebung der App; geprüft werden hier nur die Zeilen der Tabelle
vi.mock("@tanstack/react-router", () => ({ Link: () => null, useNavigate: () => () => {}, useRouter: () => ({ invalidate: async () => {} }) }));
vi.mock("@tanstack/react-start", () => {
  const kette: unknown = new Proxy(() => kette, { get: () => kette, apply: () => kette });
  return { createServerFn: kette, createMiddleware: kette, useServerFn: () => async () => ({}) };
});

// Über die Server-Funktionen liest der Import die Umgebung; im Testteil der CI ohne Datenbank fehlt sie (wie crypto.review.test.ts)
const platzhalter = {
  DATABASE_URL: "postgres://unused@localhost/unused",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "http://localhost:3000",
  HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
};
for (const [name, wert] of Object.entries(platzhalter)) process.env[name] ??= wert;
const { zeilenDerGruppe } = await import("./-verbindungen-zeilen.tsx");
type Seite = Parameters<typeof zeilenDerGruppe>[0];

/** Eine Zustimmung bei Enable Banking ohne Konto in Haben, so wie listConnections sie liefert */
const zustimmung = (status: string) => ({
  id: "eb-1",
  aspspName: "Testbank",
  psuType: "business",
  status,
  validUntil: "2026-01-01T00:00:00.000Z",
  accounts: [],
  lastSyncAt: null,
  lastError: null,
  createdAt: "2025-10-01T00:00:00.000Z",
  kontenwahl: false,
  renewSoon: false,
});
const seite = (status: string) =>
  ({
    accounts: [],
    sync: { configured: true, callbackUrl: "", connections: [zustimmung(status)], konflikte: [], stichtage: {} },
    fints: { configured: true, connections: [] },
    zahlungsdienstleister: { verbindungen: [], anbieter: [] },
    karten: { karten: [] },
    quellen: [],
    gebundeneKonten: [],
    amazon: { configured: false },
  }) as unknown as Seite;

describe("Verbindungen: Zustimmung ohne Konto in Haben (#2168)", () => {
  it("eine offene Wahl steht auf „Wahl offen“", () => {
    expect(zeilenDerGruppe(seite("wahl"), "banken")[0]?.status?.text).toBe("Wahl offen");
  });

  it("nach Ablauf der Zustimmung steht sie auf „Abgelaufen“, nicht auf „Aktiv“", () => {
    // listConnections liefert eine abgelaufene offene Wahl mit status „abgelaufen“
    expect(zeilenDerGruppe(seite("abgelaufen"), "banken")[0]?.status?.text).toBe("Abgelaufen");
  });
});
