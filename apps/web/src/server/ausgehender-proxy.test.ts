import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ueberProxy } from "./ausgehender-proxy.ts";
import { fetchAnZiel } from "./ziel.ts";

const { namen } = vi.hoisted(() => ({ namen: new Map<string, string>() }));
vi.mock("node:dns/promises", () => ({
  lookup: async (host: string) => {
    const address = namen.get(host);
    if (!address) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
    return [{ address, family: 4 }];
  },
}));

/** Ein Server spielt Proxy und Ziel: Am Proxy steht in der Anfragezeile die ganze Adresse (RFC 9112, 3.2.2) */
describe("ausgehender Proxy", () => {
  let server: Server;
  let adresse: string;
  const angekommen: string[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      angekommen.push(request.url!);
      response.end("ok");
    });
    server.on("connect", (request, socket) => {
      angekommen.push(`CONNECT ${request.url}`);
      socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    adresse = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  beforeEach(() => {
    angekommen.length = 0;
    namen.clear();
    for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY"]) {
      vi.stubEnv(name, "");
      vi.stubEnv(name.toLowerCase(), "");
    }
  });
  afterEach(() => vi.unstubAllEnvs());

  const senden = (url: string) => fetchAnZiel(url, { signal: AbortSignal.timeout(5_000), headers: {} });

  it.each(["HTTP_PROXY", "http_proxy", "ALL_PROXY"])("gibt dem Proxy den Namen, den Haben selbst nicht auflösen kann (%s)", async (name) => {
    vi.stubEnv(name, `http://${adresse}`);
    expect((await senden("http://paperless.example/api")).status).toBe(200);
    expect(angekommen).toEqual(["http://paperless.example/api"]);
  });

  it("gibt dem Proxy auch bei HTTPS den Namen", async () => {
    vi.stubEnv("HTTPS_PROXY", `http://${adresse}`);
    await expect(senden("https://paperless.example/api")).rejects.toThrow();
    expect(angekommen).toEqual(["CONNECT paperless.example:443"]);
  });

  it("schickt eine gesperrte IP-Adresse auch dem Proxy nicht", async () => {
    vi.stubEnv("HTTP_PROXY", `http://${adresse}`);
    for (const host of ["169.254.169.254", "[::ffff:169.254.169.254]", "0xa9fea9fe"])
      await expect(senden(`http://${host}/`)).rejects.toThrow("Gesperrte Adresse");
    expect(angekommen).toEqual([]);
  });

  it("sendet bei einem Namen aus NO_PROXY direkt an die geprüfte Adresse", async () => {
    vi.stubEnv("HTTP_PROXY", `http://${adresse}`);
    vi.stubEnv("NO_PROXY", "paperless.example,metadaten.example");
    namen.set("paperless.example", "127.0.0.1");
    namen.set("metadaten.example", "169.254.169.254");
    expect((await senden(`http://paperless.example:${adresse.split(":")[1]}/api`)).status).toBe(200);
    expect(angekommen).toEqual(["/api"]);
    await expect(senden("http://metadaten.example/")).rejects.toThrow("Gesperrte Adresse");
  });

  // Weicht die Auswertung von Bun ab, ginge ein Name ungeprüft direkt hinaus
  it("wertet NO_PROXY aus wie fetch", async () => {
    vi.stubEnv("HTTP_PROXY", `http://${adresse}`);
    const eintraege = [
      ...["foo.invalid", ".foo.invalid", "*.foo.invalid", "*foo.invalid", "*", "FOO.invalid", "foo.invalid.", "foo.invalid:9", "foo.invalid:80", "*:9"],
      ...["x foo.invalid", "x,, foo.invalid ,", "invalid", "oo.invalid", "foo.*", "http://foo.invalid", ".", "localhost"],
      ...["127.0.0.1", "127.0.0.1:9", "127.0.0.0/8", "127.0.0.0/8:9", "127.0.0.0/33", "127.", "0.0.1", "::1", "[::1]", "[::1]:9", "::/0", "0.0.0.0/0"],
    ];
    const ziele = ["foo.invalid", "a.foo.invalid", "foo.invalid:9", "foo.invalid.", "xfoo.invalid", "127.0.0.1:9", "[::1]:9"].map((host) => `http://${host}/`);
    for (const eintrag of eintraege) {
      vi.stubEnv("NO_PROXY", eintrag);
      for (const url of ziele) {
        angekommen.length = 0;
        await fetch(url, { signal: AbortSignal.timeout(5_000) }).catch(() => {});
        expect.soft(ueberProxy(new URL(url)), `${eintrag} bei ${url}`).toBe(angekommen.length > 0);
      }
    }
  }, 60_000);
});
