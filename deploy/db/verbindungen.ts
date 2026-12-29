import type { Server as HttpServer } from "node:http";
import { createServer, type Server, type Socket } from "node:net";

const GRENZEN = { jeAdresse: 4, gesamt: 256, fristMs: 10_000 };

/**
 * Nimmt Verbindungen für den HTTP- oder TLS-Server an und begrenzt sie schon vor dem Handshake. Wer den Port erreicht, kann
 * auch ohne Token Verbindungen offen halten; das darf das Entsperren und die Bereitschaftsprobe nicht aufhalten. Die
 * Zeitgrenzen des Servers in Bun gelten erst nach dem Handshake.
 */
export function begrenzt(innen: HttpServer, grenzen = GRENZEN): Server {
  const offen = new Map<Socket, string | undefined>();
  const server = createServer((socket) => {
    const adresse = socket.remoteAddress;
    const jeAdresse = [...offen.values()].filter((andere) => andere === adresse).length;
    if (jeAdresse >= grenzen.jeAdresse || offen.size >= grenzen.gesamt) return socket.destroy();
    offen.set(socket, adresse);
    // Nach dem Entsperren ist der Port geschlossen. Die Antwort darauf schneidet die Frist nicht mehr ab.
    const frist = setTimeout(() => {
      if (server.listening) socket.destroy();
    }, grenzen.fristMs);
    socket.on("error", () => socket.destroy());
    socket.once("close", () => {
      clearTimeout(frist);
      offen.delete(socket);
    });
    innen.emit("connection", socket);
  });
  return server;
}
