import { createServer, request as weiter } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * HTTP-Proxy mit fester Grenze für die Größe einer Anfrage, wie Cloudflare Free (100 MB) vor Haben (#1301). Der Browser
 * nutzt ihn als Proxy (`proxy` im Kontext), Adresse und Cookies der Seite bleiben also dieselben. Größere Anfragen
 * beantwortet er mit 413, ohne sie weiterzugeben; `groesste` ist die größte Anfrage, die er gesehen hat.
 */
export async function proxyMitGrenze(grenze: number) {
  const stand = { groesste: 0 };
  const server = createServer((anfrage, antwort) => {
    const angegeben = Number(anfrage.headers["content-length"] ?? 0);
    stand.groesste = Math.max(stand.groesste, angegeben);
    if (angegeben > grenze) {
      antwort.writeHead(413, { connection: "close" }).end("Request Entity Too Large");
      anfrage.destroy();
      return;
    }
    const ziel = new URL(anfrage.url ?? "/");
    const weitergabe = weiter(
      { host: ziel.hostname, port: ziel.port, path: ziel.pathname + ziel.search, method: anfrage.method, headers: anfrage.headers },
      (zurueck) => {
        antwort.writeHead(zurueck.statusCode ?? 502, zurueck.headers);
        zurueck.pipe(antwort);
      },
    );
    weitergabe.on("error", () => antwort.destroy());
    // Ohne Content-Length (chunked) zählt der Proxy selbst mit
    let gelesen = 0;
    anfrage.on("data", (stueck: Buffer) => {
      gelesen += stueck.byteLength;
      stand.groesste = Math.max(stand.groesste, gelesen);
      if (gelesen > grenze) {
        weitergabe.destroy();
        antwort.writeHead(413, { connection: "close" }).end("Request Entity Too Large");
        anfrage.destroy();
      }
    });
    anfrage.pipe(weitergabe);
  });
  await new Promise<void>((bereit) => server.listen(0, "127.0.0.1", bereit));
  return {
    stand,
    // <-loopback>: Chromium nimmt localhost sonst am Proxy vorbei
    proxy: { server: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, bypass: "<-loopback>" },
    schliessen: () => new Promise<void>((fertig) => server.close(() => fertig())),
  };
}
