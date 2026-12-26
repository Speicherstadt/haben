import { describe, expect, it, vi } from "vitest";
import { loeschSchluesselClient } from "./ebay-loeschung-schluessel.ts";

const zugang = async () => ({ clientId: "test-app", clientSecret: "nur-test", sandbox: true });
describe("eBay-Benachrichtigungsschlüssel", () => {
  it("speichert fehlgeschlagene Schlüsselabfragen eine Minute und versucht danach erneut", async () => {
    const zeit = vi.spyOn(Date, "now").mockReturnValue(100_000);
    const request = vi.fn(async () => new Response(null, { status: 500 }));
    try {
      const client = loeschSchluesselClient(zugang, request as typeof fetch);
      await expect(client("erfunden")).rejects.toThrow();
      await expect(client("erfunden")).rejects.toThrow();
      expect(request).toHaveBeenCalledTimes(1);
      zeit.mockReturnValue(160_000);
      await expect(client("erfunden")).rejects.toThrow();
      expect(request).toHaveBeenCalledTimes(2);
    } finally {
      zeit.mockRestore();
    }
  });
  it("holt den Anwendungstoken und Schlüssel nur beim Anbieter und fasst parallele Abrufe zusammen", async () => {
    const request = vi.fn(async (url: string | URL | Request, options?: RequestInit) => {
      expect(options?.redirect).toBe("error");
      if (String(url).endsWith("/token")) {
        expect(options?.body?.toString()).toContain("grant_type=client_credentials");
        return Response.json({ access_token: "test-token" });
      }
      expect(String(url)).toBe("https://api.sandbox.ebay.com/commerce/notification/v1/public_key/key-1");
      return Response.json({ key: "-----BEGIN PUBLIC KEY-----test-----END PUBLIC KEY-----" });
    });
    const client = loeschSchluesselClient(zugang, request as typeof fetch);
    const result = await Promise.all([client("key-1"), client("key-1")]);
    expect(result[0]).toBe(result[1]);
    expect(await client("key-1")).toBe(result[0]);
    expect(request).toHaveBeenCalledTimes(2);
    await expect(client("../fremd")).rejects.toThrow("Schlüsselkennung");
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("begrenzt auch einen Ansturm unbekannter Schlüssel und gibt keine Anbieterantwort weiter", async () => {
    const request = vi.fn(async () => new Response("secret-antwort", { status: 500 }));
    const client = loeschSchluesselClient(zugang, request as typeof fetch);
    for (let i = 0; i < 10; i++) await expect(client("key-" + i, `192.0.2.${i}`)).rejects.toThrow("Anwendungszugang nicht erreichbar");
    await expect(client("key-weiter", "192.0.2.99")).rejects.toThrow("begrenzt");
    expect(request).toHaveBeenCalledTimes(10);
  });
  it("holt den Anwendungstoken erst nach seinem Ablauf neu, nach einer Ablehnung sofort", async () => {
    const zeit = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    let abgelehnt = false;
    const tokens = vi.fn();
    const request = vi.fn(async (url: string | URL | Request) => {
      if (!String(url).endsWith("/token")) return abgelehnt ? new Response(null, { status: 401 }) : Response.json({ key: "schluessel" });
      tokens();
      return Response.json({ access_token: "test-token", expires_in: 7200 });
    });
    try {
      const client = loeschSchluesselClient(zugang, request as typeof fetch);
      await client("key-1");
      await client("key-2");
      expect(tokens).toHaveBeenCalledTimes(1);
      zeit.mockReturnValue(1_000_000 + 7_200_000);
      await client("key-3");
      expect(tokens).toHaveBeenCalledTimes(2);
      abgelehnt = true;
      await expect(client("key-4")).rejects.toThrow("nicht erreichbar");
      abgelehnt = false;
      await client("key-5");
      expect(tokens).toHaveBeenCalledTimes(3);
    } finally {
      zeit.mockRestore();
    }
  });
  it("sperrt einen Schlüssel nicht, den nur die gemeinsame Grenze abgewiesen hat", async () => {
    const zeit = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const request = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith("/token") ? Response.json({ access_token: "test-token", expires_in: 7200 }) : Response.json({ key: "schluessel" }),
    );
    try {
      const client = loeschSchluesselClient(zugang, request as typeof fetch);
      for (let i = 0; i < 9; i++) await client("key-" + i, `192.0.2.${i}`);
      zeit.mockReturnValue(1_059_000);
      await client("key-9", "192.0.2.9");
      await expect(client("echt", "192.0.2.99")).rejects.toThrow("begrenzt");
      zeit.mockReturnValue(1_060_000);
      expect(await client("echt", "192.0.2.99")).toBe("schluessel");
    } finally {
      zeit.mockRestore();
    }
  });
  it("lädt einen abgelaufenen Signaturschlüssel an der Ablaufgrenze erneut", async () => {
    const zeit = vi.spyOn(Date, "now").mockReturnValue(new Date("2026-12-04T10:00:00Z").getTime());
    let version = 0;
    const request = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith("/token") ? Response.json({ access_token: "test-token" }) : Response.json({ key: "schluessel-" + ++version }),
    );
    try {
      const client = loeschSchluesselClient(zugang, request as typeof fetch);
      expect(await client("rotation-7")).toBe("schluessel-1");
      zeit.mockReturnValue(new Date("2026-12-04T10:59:59.999Z").getTime());
      expect(await client("rotation-7")).toBe("schluessel-1");
      expect(request).toHaveBeenCalledTimes(2);
      zeit.mockReturnValue(new Date("2026-12-04T11:00:00Z").getTime());
      expect(await client("rotation-7")).toBe("schluessel-2");
      expect(request).toHaveBeenCalledTimes(4);
    } finally {
      zeit.mockRestore();
    }
  });
});
