import { createServer, type RequestListener } from "node:http";
import { type AddressInfo, connect, type Server, type Socket } from "node:net";
import { Duplex } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import { begrenzt } from "./verbindungen.ts";

const GRENZEN = { jeAdresse: 2, gesamt: 5, fristMs: 300 };
const offen: { server: Server; sockets: Socket[] }[] = [];
afterEach(() => {
  for (const { server, sockets } of offen.splice(0)) {
    for (const socket of sockets) socket.destroy();
    server.close();
  }
});

async function start(antwort: RequestListener = (_req, res) => res.end("bereit"), grenzen = GRENZEN) {
  const server = begrenzt(createServer(antwort), grenzen);
  const sockets: Socket[] = [];
  offen.push({ server, sockets });
  await new Promise<void>((fertig) => server.listen(0, "127.0.0.1", fertig));
  const { port } = server.address() as AddressInfo;
  /** Öffnet eine Verbindung, schickt den Text und liefert alles, was bis zum Schließen kommt. */
  const senden = (text: string) => {
    const socket = connect(port, "127.0.0.1");
    sockets.push(socket);
    socket.on("error", () => socket.destroy());
    if (text) socket.write(text);
    return new Promise<string>((fertig) => {
      let empfangen = "";
      socket.on("data", (teil) => (empfangen += teil));
      socket.on("close", () => fertig(empfangen));
    });
  };
  return { server, senden };
}

/** Wie eine angenommene Verbindung, aber mit frei gewählter Gegenstelle. */
function verbindung(server: Server, remoteAddress: string) {
  const socket = Object.assign(new Duplex({ read() {}, write: (_teil, _art, fertig) => fertig() }), { remoteAddress });
  server.emit("connection", socket);
  return socket;
}

const ANFRAGE = "GET /bereit HTTP/1.1\r\nHost: db\r\nConnection: close\r\n\r\n";

it("schließt eine Verbindung ohne vollständige Anfrage nach der Frist und nimmt danach wieder an", async () => {
  const { senden } = await start();
  // Eine schickt nichts, die andere nur den Anfang: Beide Plätze der Adresse sind belegt
  const gehalten = [senden(""), senden("GET /bereit HTTP/1.1\r\n")];
  await new Promise((fertig) => setTimeout(fertig, 50));
  expect(await senden(ANFRAGE)).toBe("");
  await Promise.all(gehalten);
  expect(await senden(ANFRAGE)).toContain("200 OK");
});

it("hält mit den Verbindungen einer Adresse keine andere auf", async () => {
  const { server } = await start();
  const fremde = Array.from({ length: 10 }, () => verbindung(server, "172.18.0.1"));
  expect(fremde.map((socket) => socket.destroyed)).toEqual([false, false, ...Array(8).fill(true)]);
  expect(verbindung(server, "127.0.0.1").destroyed).toBe(false);
});

it("gibt den Platz einer Adresse frei, sobald die Verbindung endet", async () => {
  const { server } = await start();
  const [erste] = [verbindung(server, "172.18.0.1"), verbindung(server, "172.18.0.1")];
  erste!.destroy();
  await new Promise((fertig) => erste!.once("close", fertig));
  expect(verbindung(server, "172.18.0.1").destroyed).toBe(false);
  expect(verbindung(server, "172.18.0.1").destroyed).toBe(true);
});

it("begrenzt die Verbindungen aller Adressen zusammen", async () => {
  const { server } = await start();
  const viele = Array.from({ length: 6 }, (_, i) => verbindung(server, `172.18.0.${i + 2}`));
  expect(viele.map((socket) => socket.destroyed)).toEqual([false, false, false, false, false, true]);
  viele[0]!.destroy();
  await new Promise((fertig) => viele[0]!.once("close", fertig));
  expect(verbindung(server, "172.18.0.9").destroyed).toBe(false);
});

it("schneidet die Antwort auf ein langes Entsperren nicht mit der Frist ab", async () => {
  const { server, senden } = await start((_req, res) => {
    // Wie oeffnen() in volume.ts: blockiert länger als die Frist, danach schließt der Port
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, GRENZEN.fristMs * 2);
    setTimeout(() => res.end("entsperrt"), 20);
    server.close();
  });
  expect(await senden(ANFRAGE)).toContain("entsperrt");
});

it("nimmt im Betrieb vier Verbindungen je Adresse und 256 insgesamt an, jede ohne Anfrage höchstens zehn Sekunden", async () => {
  const server = begrenzt(createServer());
  offen.push({ server, sockets: [] });
  await new Promise<void>((fertig) => server.listen(0, "127.0.0.1", fertig));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const angenommen: Duplex[] = [];
    for (let i = 1; i <= 64; i++) {
      const fuenf = Array.from({ length: 5 }, () => verbindung(server, `172.18.0.${i}`));
      expect(fuenf.map((socket) => socket.destroyed)).toEqual([false, false, false, false, true]);
      angenommen.push(...fuenf.slice(0, 4));
    }
    expect(verbindung(server, "172.18.0.65").destroyed).toBe(true);
    vi.advanceTimersByTime(9_999);
    expect(angenommen.some((socket) => socket.destroyed)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(angenommen.every((socket) => socket.destroyed)).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
