import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { erneuereSso, merkeSsoKonto, schliesseSsoErneuerungHinweis, ssoErneuerungStand, vergissSsoKonto } from "./sso-erneuerung.ts";

class Channel {
  static instances: Channel[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor(readonly name: string) {
    Channel.instances.push(this);
  }
  close() {}
}

const ID = "123e4567-e89b-42d3-a456-426614174000";
const open = vi.fn();

function session(id = "inhaber", role = "inhaber"): Response {
  return Response.json({
    user: { id, role: null },
    session: { ssoRole: role, ssoExpiresAt: new Date(Date.now() + 60_000).toISOString() },
  });
}

describe("SSO-Popup-Koordinator", () => {
  beforeEach(() => {
    Channel.instances = [];
    open.mockReset();
    open.mockReturnValue({ close: vi.fn() });
    vi.stubGlobal("crypto", { randomUUID: () => ID });
    vi.stubGlobal("BroadcastChannel", Channel);
    vi.stubGlobal("window", {
      open,
      localStorage: { setItem: vi.fn(), removeItem: vi.fn() },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    merkeSsoKonto({ id: "inhaber", role: "inhaber", ssoExpiresAt: Date.now() - 1 });
  });

  afterEach(() => {
    vergissSsoKonto();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("prüft nach der Popup-Meldung die Sitzung beim Server und übernimmt dieselbe Identität", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(session()));
    const result = erneuereSso();
    expect(open).toHaveBeenCalledWith(`/sso/erneuern?anmelden=sso&v=${ID}`, `haben-sso-${ID}`, "popup,width=560,height=760");
    const channel = Channel.instances[0]!;
    channel.onmessage?.({ data: { v: ID, art: "fertig" } });
    await expect(result).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledWith("/api/auth/get-session", { credentials: "same-origin", cache: "no-store" });
  });

  it("akzeptiert kein anderes Konto nach der Popup-Meldung", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(session("anderes-konto")));
    const result = erneuereSso();
    Channel.instances[0]!.onmessage?.({ data: { v: ID, art: "fertig" } });
    await expect(result).resolves.toEqual({ ok: false, grund: "konto" });
  });

  it("akzeptiert keine geänderte Rolle nach der Popup-Meldung", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(session("inhaber", "steuerberatung")));
    const result = erneuereSso();
    Channel.instances[0]!.onmessage?.({ data: { v: ID, art: "fertig" } });
    await expect(result).resolves.toEqual({ ok: false, grund: "rolle" });
  });

  it("hält die automatische Sperre nach einem blockierten Popup auch nach dem Schließen des Hinweises bei", async () => {
    open.mockReturnValue(null);
    await expect(erneuereSso()).resolves.toEqual({ ok: false, grund: "popup-blockiert" });
    schliesseSsoErneuerungHinweis();
    open.mockReturnValue({ close: vi.fn() });
    await expect(erneuereSso()).resolves.toEqual({ ok: false, grund: "popup-blockiert" });
    expect(ssoErneuerungStand()).toEqual({ art: "fehler", grund: "popup-blockiert" });
    expect(open).toHaveBeenCalledTimes(1);
  });
});
