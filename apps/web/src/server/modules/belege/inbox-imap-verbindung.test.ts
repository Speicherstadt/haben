import { once } from "node:events";
import { createServer, type Server, type Socket } from "node:net";
import { createInterface } from "node:readline";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* Der Abruf gegen einen IMAP-Server auf 127.0.0.1: Eine unlesbare Mail oder ein Server ohne Ende hält ihn nicht auf */

vi.mock("imapflow", async (original) => {
  const echt = await original<typeof import("imapflow")>();
  // Nur für den Testserver ohne TLS; alles andere bleibt
  return {
    ...echt,
    ImapFlow: class extends echt.ImapFlow {
      constructor(options: ConstructorParameters<typeof echt.ImapFlow>[0]) {
        super({ ...options, secure: false, doSTARTTLS: false });
      }
    },
  };
});

const { imapConnect } = await import("./inbox-imap.ts");

const EMPFAENGER = '(NIL NIL "a" "b.example")';
const umschlag = (an: string) => `ENVELOPE ("28 Dec 2026 10:00:00 +0100" "Beleg" (("K" NIL "k" "kunde.example")) NIL NIL (${an}) NIL NIL NIL "<m@k.example>")`;
const STRUKTUR = 'BODYSTRUCTURE ("APPLICATION" "PDF" NIL NIL NIL "BASE64" 100 NIL NIL NIL NIL)';

describe("Postfach für Belege: Verbindung", () => {
  let server: Server;
  const sockets: Socket[] = [];
  const timer: ReturnType<typeof setInterval>[] = [];
  const zustand = { ohneEnde: "", unlesbar: false, neuNummeriert: false, verbindungen: 0 };

  beforeEach(async () => {
    Object.assign(zustand, { ohneEnde: "", unlesbar: false, neuNummeriert: false, verbindungen: 0 });
    server = createServer((socket) => {
      const verbindung = ++zustand.verbindungen;
      sockets.push(socket);
      socket.on("error", () => {});
      socket.write("* PREAUTH [CAPABILITY IMAP4rev1 UIDPLUS] bereit\r\n");
      createInterface({ input: socket }).on("line", (zeile) => {
        const senden = (text: string) => {
          if (!socket.destroyed) socket.write(text, () => {});
        };
        if (zustand.ohneEnde && zeile.includes(` ${zustand.ohneEnde}`)) {
          timer.push(setInterval(() => senden("* OK Moment\r\n"), 20));
          return;
        }
        if (/ LIST /.test(zeile)) senden('* LIST () "/" INBOX\r\n');
        if (/ SELECT /.test(zeile)) senden(`* 3 EXISTS\r\n* OK [UIDVALIDITY ${zustand.neuNummeriert ? verbindung : 7}] gilt\r\n`);
        if (/ SEARCH /.test(zeile)) senden("* SEARCH 1 2 3\r\n");
        const gefragt = / UID FETCH (\S+) /.exec(zeile)?.[1];
        for (const uid of [1, 2, 3]) {
          if (!["1:3", "1,2,3", String(uid)].includes(gefragt ?? "")) continue;
          // Mehr Empfänger, als imapflow in einer Antwort liest: Es schließt die Verbindung
          const an = zustand.unlesbar && uid === 2 ? EMPFAENGER.repeat(200_000) : EMPFAENGER;
          senden(`* ${uid} FETCH (UID ${uid} ${umschlag(an)} ${STRUKTUR})\r\n`);
        }
        senden(`${zeile.split(" ")[0]} OK fertig\r\n`);
      });
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const t of timer.splice(0)) clearInterval(t);
    for (const s of sockets.splice(0)) s.destroy();
    server.close();
  });

  const oeffnen = (gesamtfrist?: number) => {
    const { port } = server.address() as { port: number };
    const settings = { host: "127.0.0.1", port, secure: true, username: "m", transport: "imap", afterFetch: "seen" };
    return imapConnect(settings as Parameters<typeof imapConnect>[0], "x", "INBOX", undefined, gesamtfrist);
  };
  const lesen = async () => {
    const postfach = await oeffnen();
    const uids: number[] = [];
    try {
      for await (const { uid } of postfach.envelopes(await postfach.unseen())) uids.push(uid);
    } finally {
      await postfach.close();
    }
    return uids;
  };

  it("liest gewöhnliche Mails über eine Verbindung", async () => {
    expect(await lesen()).toEqual([1, 2, 3]);
    expect(zustand.verbindungen).toBe(1);
  });

  it("überspringt eine Mail mit unlesbarem Umschlag, meldet sie und liest die übrigen", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    zustand.unlesbar = true;
    expect(await lesen()).toEqual([1, 3]);
    expect(warn.mock.calls.map(([text]) => text)).toEqual([
      "Postfach für Belege: Struktur im Block nicht lesbar, jede Mail einzeln",
      "Postfach für Belege: Struktur von Mail 2 nicht lesbar, sie wird geladen",
      "Postfach für Belege: Umschlag von Mail 2 nicht lesbar, sie bleibt ungelesen im Postfach",
    ]);
  }, 30_000);

  it("arbeitet nicht mit alten Nummern weiter, wenn der Server die Mails neu nummeriert hat", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    Object.assign(zustand, { unlesbar: true, neuNummeriert: true });
    await expect(lesen()).rejects.toThrow("neu nummeriert");
  }, 30_000);

  it.each(["UID SEARCH", "UID FETCH"])("endet mit der Gesamtfrist, auch wenn der Server bei %s ständig Lebenszeichen schickt", async (befehl) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    zustand.ohneEnde = befehl;
    const postfach = await oeffnen(500);
    const lauf = async () => {
      for await (const _ of postfach.envelopes(await postfach.unseen()));
    };
    await expect(lauf()).rejects.toThrow("zu lange gedauert");
    await postfach.close();
    expect(zustand.verbindungen).toBe(1);
  });

  it("endet mit der Gesamtfrist auch beim Öffnen des Ordners", async () => {
    zustand.ohneEnde = "SELECT";
    await expect(oeffnen(500)).rejects.toThrow("zu lange gedauert");
  });
});
