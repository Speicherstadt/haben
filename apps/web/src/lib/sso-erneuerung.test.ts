import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSsoFetch,
  merkeSsoKonto,
  schliesseSsoErneuerungHinweis,
  UNKLARES_ERGEBNIS,
  vergissSsoKonto,
  type SsoErneuerungResult,
} from "./sso-erneuerung.ts";
import { SSO_VORAB_HEADER, SSO_VORAB_VALUE } from "./sso-vorab.ts";

const URL = "https://haben.test/_serverFn/speichern";
const INIT = { method: "POST", headers: { "x-test": "unveraendert" }, body: '{"data":"Entwurf"}' } satisfies RequestInit;

function vorab(): Response {
  return new Response("Nicht angemeldet", { status: 401, headers: { [SSO_VORAB_HEADER]: SSO_VORAB_VALUE } });
}

function renewal(result: SsoErneuerungResult = { ok: true }) {
  return vi.fn<() => Promise<SsoErneuerungResult>>().mockResolvedValue(result);
}

describe("SSO-Transport", () => {
  beforeEach(() => {
    merkeSsoKonto({ id: "inhaber", role: "inhaber", ssoExpiresAt: Date.now() + 60_000 });
  });
  afterEach(() => {
    vergissSsoKonto();
    vi.restoreAllMocks();
  });

  it("wiederholt nur die vor Ausführung abgelehnte Anfrage genau einmal mit identischem RequestInit", async () => {
    const base = vi.fn<typeof fetch>().mockResolvedValueOnce(vorab()).mockResolvedValueOnce(new Response("gespeichert"));
    const renew = renewal();
    const response = await createSsoFetch(base, renew)(URL, INIT);
    expect(await response.text()).toBe("gespeichert");
    expect(base).toHaveBeenCalledTimes(2);
    expect(base).toHaveBeenNthCalledWith(1, URL, INIT);
    expect(base).toHaveBeenNthCalledWith(2, URL, INIT);
    expect(renew).toHaveBeenCalledTimes(1);
  });

  it("verwendet dasselbe FormData samt Datei erneut, ohne es zu klonen oder neu aufzubauen", async () => {
    const body = new FormData();
    body.set("datei", new File(["Beleg"], "beleg.pdf"));
    const init = { ...INIT, body };
    const base = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(vorab())
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    await createSsoFetch(base, renewal())(URL, init);
    expect(base).toHaveBeenCalledTimes(2);
    expect(base.mock.calls[0]![1]?.body).toBe(body);
    expect(base.mock.calls[1]![1]?.body).toBe(body);
  });

  it("erkennt eine abgelaufene lokale Frist vor dem ersten Senden", async () => {
    merkeSsoKonto({ id: "inhaber", role: "inhaber", ssoExpiresAt: Date.now() - 1 });
    const base = vi.fn<typeof fetch>().mockResolvedValue(new Response("gespeichert"));
    const renew = renewal();
    const response = await createSsoFetch(base, renew)(URL, INIT);
    expect(response.status).toBe(200);
    expect(renew).toHaveBeenCalledTimes(1);
    expect(base).toHaveBeenCalledTimes(1);
  });

  it.each(["POST", "PUT"])("behandelt eine allgemeine 401 auf %s als unbekannten Ausgang und wiederholt nicht", async (method) => {
    const base = vi.fn<typeof fetch>().mockResolvedValue(new Response("allgemein", { status: 401 }));
    const renew = renewal();
    await expect(createSsoFetch(base, renew)(URL, { ...INIT, method })).rejects.toThrow(UNKLARES_ERGEBNIS);
    expect(base).toHaveBeenCalledTimes(1);
    expect(renew).not.toHaveBeenCalled();
  });

  it.each([500, 502, 503])("wiederholt einen HTTP-%i-Fehler nicht", async (status) => {
    const base = vi.fn<typeof fetch>().mockResolvedValue(new Response("Fehler", { status }));
    const renew = renewal();
    await expect(createSsoFetch(base, renew)(URL, INIT)).rejects.toThrow(UNKLARES_ERGEBNIS);
    expect(base).toHaveBeenCalledTimes(1);
    expect(renew).not.toHaveBeenCalled();
  });

  it("wiederholt einen Netzwerkfehler nicht", async () => {
    const base = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline"));
    const renew = renewal();
    await expect(createSsoFetch(base, renew)(URL, INIT)).rejects.toThrow(UNKLARES_ERGEBNIS);
    expect(base).toHaveBeenCalledTimes(1);
    expect(renew).not.toHaveBeenCalled();
  });

  it("sendet nach fehlgeschlagener Erneuerung keinen Schreibzugriff", async () => {
    const base = vi.fn<typeof fetch>().mockResolvedValue(vorab());
    const renew = renewal({ ok: false, grund: "gruppe" });
    await expect(createSsoFetch(base, renew)(URL, INIT)).rejects.toThrow(/nicht ausgeführt/);
    expect(base).toHaveBeenCalledTimes(1);
  });

  it("meldet einen unbekannten Ausgang nach der Wiederholung und sendet kein drittes Mal", async () => {
    const base = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(vorab())
      .mockResolvedValueOnce(new Response("kaputt", { status: 500 }));
    await expect(createSsoFetch(base, renewal())(URL, INIT)).rejects.toThrow(UNKLARES_ERGEBNIS);
    expect(base).toHaveBeenCalledTimes(2);
  });

  it.each([
    { lokalAbgelaufen: false, erwarteteRequests: 2 },
    { lokalAbgelaufen: true, erwarteteRequests: 1 },
  ])(
    "sperrt nach einer zweiten Vorab-Ablehnung weitere automatische Erneuerungen (lokal abgelaufen: $lokalAbgelaufen)",
    async ({ lokalAbgelaufen, erwarteteRequests }) => {
      if (lokalAbgelaufen) merkeSsoKonto({ id: "inhaber", role: "inhaber", ssoExpiresAt: Date.now() - 1 });
      const base = vi.fn<typeof fetch>().mockResolvedValue(vorab());
      const renew = renewal();
      const fetcher = createSsoFetch(base, renew);
      await expect(fetcher(URL, INIT)).rejects.toThrow(/nicht angenommen/);
      schliesseSsoErneuerungHinweis();
      await expect(fetcher(URL, INIT)).rejects.toThrow(/nicht angenommen/);
      expect(base).toHaveBeenCalledTimes(erwarteteRequests);
      expect(renew).toHaveBeenCalledTimes(1);
    },
  );

  it("öffnet für GET und den Standardmodus keine Erneuerung und verändert deren 401 nicht", async () => {
    const base = vi.fn<typeof fetch>().mockResolvedValue(new Response("weiter", { status: 401 }));
    const renew = renewal();
    const get = await createSsoFetch(base, renew)(URL, { method: "GET" });
    expect(get.status).toBe(401);
    merkeSsoKonto({ id: "inhaber", role: "inhaber", ssoExpiresAt: null });
    const standard = await createSsoFetch(base, renew)(URL, INIT);
    expect(standard.status).toBe(401);
    expect(renew).not.toHaveBeenCalled();
    expect(base).toHaveBeenCalledTimes(2);
  });

  it("startet für einen bereits abgebrochenen Request keine Erneuerung", async () => {
    const controller = new AbortController();
    controller.abort();
    const base = vi.fn<typeof fetch>().mockResolvedValue(vorab());
    const renew = renewal();
    const response = await createSsoFetch(base, renew)(URL, { ...INIT, signal: controller.signal });
    expect(response.status).toBe(401);
    expect(renew).not.toHaveBeenCalled();
    expect(base).toHaveBeenCalledTimes(1);
  });
});
