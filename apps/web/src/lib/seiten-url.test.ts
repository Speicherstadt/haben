import { describe, expect, it } from "vitest";
import { checkPageUrl, sharesHost } from "./seiten-url.ts";

const HABEN = "https://haben.example.de";

describe("checkPageUrl", () => {
  it("nimmt https und http auf einem anderen Host an und bereinigt die Adresse", () => {
    expect(checkPageUrl("  https://n8n.example.de/webhook/bestellungen  ", HABEN)).toEqual({ ok: true, url: "https://n8n.example.de/webhook/bestellungen" });
    expect(checkPageUrl("http://192.168.1.20:5678/form", HABEN)).toEqual({ ok: true, url: "http://192.168.1.20:5678/form" });
    expect(checkPageUrl("https://example.de/", HABEN)).toEqual({ ok: true, url: "https://example.de/" });
  });

  it("lehnt andere Protokolle und unvollständige Adressen ab", () => {
    for (const raw of ["javascript:alert(1)", "data:text/html,<p>x</p>", "ftp://example.de/", "n8n.example.de", "", "/bestellungen"]) {
      expect(checkPageUrl(raw, HABEN), raw).toEqual({ ok: false, message: expect.stringMatching(/https:\/\//) });
    }
  });

  it("lehnt Zugangsdaten in der Adresse ab", () => {
    expect(checkPageUrl("https://max:geheim@n8n.example.de/", HABEN)).toEqual({ ok: false, message: expect.stringMatching(/Passwort/) });
  });

  it("lehnt die Herkunft von Haben selbst ab, auch mit anderem Pfad oder Großschreibung", () => {
    for (const raw of ["https://haben.example.de/bestellungen", "https://HABEN.example.de:443/", "https://haben.example.de"]) {
      expect(checkPageUrl(raw, HABEN), raw).toEqual({ ok: false, message: expect.stringMatching(/andere(n)? Adresse/) });
    }
  });

  // Cookies gelten je Hostname, nicht je Port oder Protokoll (RFC 6265, 8.5)
  const GLEICHER_HOST = ["https://haben.example.de:8443/", "http://haben.example.de/", "https://haben.example.de./", "https://HABEN.example.de.:8443/a"];

  it("lehnt denselben Hostnamen auch mit anderem Port, Protokoll oder abschließendem Punkt ab", () => {
    for (const raw of GLEICHER_HOST) {
      expect(sharesHost(raw, HABEN), raw).toBe(true);
      expect(checkPageUrl(raw, HABEN), raw).toEqual({ ok: false, message: expect.stringMatching(/anderer Port reicht nicht/) });
    }
    expect(checkPageUrl("http://192.168.1.20:5678/form", "http://192.168.1.20:3000")).toMatchObject({ ok: false });
    expect(sharesHost("https://n8n.example.de/", HABEN)).toBe(false);
  });

  it("nimmt vorhandene Einträge auf demselben Hostnamen weiter an, die Herkunft von Haben selbst nicht", () => {
    for (const raw of GLEICHER_HOST) expect(checkPageUrl(raw, HABEN, { vorhanden: true }), raw).toMatchObject({ ok: true });
    expect(checkPageUrl("https://haben.example.de/bank", HABEN, { vorhanden: true })).toMatchObject({ ok: false });
  });
});
