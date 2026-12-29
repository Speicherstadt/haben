import { beforeEach, describe, expect, it, vi } from "vitest";

/** Gemockter ImapFlow: welche Ordner es gibt und was die Ablage aufruft */
const state = {
  boxes: [] as string[],
  calls: [] as string[],
  appended: [] as { folder: string; raw: string; flags: string[] }[],
  fail: "",
  /** imapflow liefert undefined statt eines Ergebnisses, etwa wenn die Sitzung nicht mehr angemeldet ist */
  ohneErgebnis: false,
  /** Zeitüberschreitung mitten im APPEND: imapflow meldet sie als Ereignis „error“ aus einem Timer */
  zeitueberschreitung: false,
  /** Was emit("error") ohne Listener geworfen hätte; im Server wäre das ein uncaughtException */
  unbehandelt: undefined as unknown,
  prefix: "",
  /** Schritt, auf den der Server nie antwortet; erst close() lässt ihn scheitern, wie in imapflow */
  haengt: "" as "" | "connect" | "append" | "logout",
  abbrechen: undefined as undefined | ((error: Error) => void),
  options: {} as Record<string, unknown>,
};

vi.mock("imapflow", async () => {
  const { EventEmitter } = await import("node:events");
  return {
    ImapFlow: class extends EventEmitter {
      options: Record<string, unknown>;
      namespace = { prefix: state.prefix, delimiter: "." };
      constructor(options: Record<string, unknown>) {
        super();
        this.options = options;
        state.options = options;
        state.calls.push(`connect ${String(options.host)}:${String(options.port)} secure=${String(options.secure)}`);
      }
      private async warte(schritt: string) {
        if (state.haengt === schritt) await new Promise((_, reject) => (state.abbrechen = reject));
      }
      close() {
        state.calls.push("close");
        state.abbrechen?.(new Error("Connection not available"));
      }
      async connect() {
        await this.warte("connect");
      }
      async list() {
        return state.boxes.map((path) => ({ path }));
      }
      async mailboxCreate(path: string) {
        state.calls.push(`create ${path}`);
        state.boxes.push(path);
      }
      async append(folder: string, raw: Buffer, flags: string[]) {
        await this.warte("append");
        if (state.fail) throw Object.assign(new Error("Command failed"), { responseText: state.fail });
        if (state.ohneErgebnis) return undefined;
        if (state.zeitueberschreitung) {
          // wie emitError() in imapflow: Verbindung schließen (bricht den Befehl ab), dann das Ereignis „error“
          const fehler = Object.assign(new Error("Socket timeout"), { code: "ETIMEOUT" });
          return new Promise((_, reject) =>
            setTimeout(() => {
              setImmediate(() => reject(fehler));
              try {
                this.emit("error", fehler);
              } catch (error) {
                state.unbehandelt = error;
              }
            }),
          );
        }
        state.appended.push({ folder, raw: raw.toString("utf8"), flags });
        return { destination: folder, uid: 1 };
      }
      async logout() {
        state.calls.push("logout");
        await this.warte("logout");
      }
    },
  };
});

vi.mock("../../crypto.ts", () => ({ decrypt: () => new TextEncoder().encode("geheim") }));

const { ablegen } = await import("./ablage.ts");
const { imapHostFor } = await import("./imap-client.ts");

const settings = (patch: Record<string, unknown> = {}) =>
  ({
    host: "smtp.example.de",
    imapHost: "",
    username: "max",
    ciphertext: new Uint8Array([1]),
    sentFolder: "Rechnungen gesendet",
    ...patch,
  }) as unknown as Parameters<typeof ablegen>[0];

describe("Ablage gesendeter Mails per IMAP (#2326)", () => {
  beforeEach(() => {
    state.boxes = ["INBOX", "Gesendet"];
    state.calls = [];
    state.appended = [];
    state.fail = "";
    state.ohneErgebnis = false;
    state.zeitueberschreitung = false;
    state.unbehandelt = undefined;
    state.prefix = "";
    state.haengt = "";
    state.abbrechen = undefined;
  });

  it("leitet den IMAP-Server aus dem SMTP-Server ab, ein eingetragener gilt", () => {
    expect(imapHostFor({ host: "smtp.example.de", imapHost: "" })).toBe("imap.example.de");
    expect(imapHostFor({ host: "SMTP.Example.de", imapHost: "" })).toBe("imap.Example.de");
    expect(imapHostFor({ host: "posteo.de", imapHost: "" })).toBe("posteo.de");
    expect(imapHostFor({ host: "smtp.example.de", imapHost: "mail.example.de" })).toBe("mail.example.de");
  });

  it("legt einen fehlenden Ordner an und die Nachricht als gelesen hinein, über TLS auf Port 993", async () => {
    expect(await ablegen(settings(), Buffer.from("Subject: Rechnung 1\r\n\r\nHallo"))).toBeNull();
    expect(state.calls).toEqual(["connect imap.example.de:993 secure=true", "create Rechnungen gesendet", "logout"]);
    expect(state.appended).toEqual([{ folder: "Rechnungen gesendet", raw: "Subject: Rechnung 1\r\n\r\nHallo", flags: ["\\Seen"] }]);
    // ein nicht erreichbarer Server hält den Versand nicht länger auf als beim SMTP-Zugang
    expect(state.options).toMatchObject({ connectionTimeout: 15_000, greetingTimeout: 15_000 });
  });

  it("erkennt einen vorhandenen Ordner auch mit dem Präfix des Namensraums (INBOX.)", async () => {
    state.prefix = "INBOX.";
    state.boxes = ["INBOX", "INBOX.Rechnungen gesendet"];
    await ablegen(settings(), Buffer.from("x"));
    expect(state.calls).not.toContain("create Rechnungen gesendet");
  });

  it("legt einen vorhandenen Ordner nicht noch einmal an", async () => {
    await ablegen(settings({ sentFolder: "Gesendet" }), Buffer.from("x"));
    expect(state.calls).not.toContain("create Gesendet");
    expect(state.appended.map((a) => a.folder)).toEqual(["Gesendet"]);
  });

  it("liefert den Grund des Servers, statt zu werfen, und meldet sich trotzdem ab", async () => {
    state.fail = "[OVERQUOTA] Postfach voll";
    expect(await ablegen(settings(), Buffer.from("x"))).toBe("Nicht in „Rechnungen gesendet“ abgelegt: [OVERQUOTA] Postfach voll");
    expect(state.calls.at(-1)).toBe("logout");
  });

  it("zählt ein APPEND ohne Ergebnis nicht als abgelegt", async () => {
    state.ohneErgebnis = true;
    expect(await ablegen(settings(), Buffer.from("x"))).toBe(
      "Nicht in „Rechnungen gesendet“ abgelegt: Der Server hat die Mail nicht in „Rechnungen gesendet“ angenommen.",
    );
  });

  it("fängt eine abgebrochene Verbindung während der Ablage ab, statt den Server mit einem unbehandelten „error“ zu beenden", async () => {
    state.zeitueberschreitung = true;
    expect(await ablegen(settings(), Buffer.from("x"))).toBe("Nicht in „Rechnungen gesendet“ abgelegt: Socket timeout");
    expect(state.unbehandelt).toBeUndefined();
  });

  it.each([
    ["connect", "Nicht in „Rechnungen gesendet“ abgelegt: Die Ablage hat zu lange gedauert und wurde abgebrochen."],
    ["append", "Nicht in „Rechnungen gesendet“ abgelegt: Die Ablage hat zu lange gedauert und wurde abgebrochen."],
    // Die Mail liegt schon im Ordner: Nur das Abmelden bleibt aus
    ["logout", null],
  ] as const)("endet nach der Gesamtfrist, wenn der Server bei %s nicht antwortet", async (schritt, erwartet) => {
    vi.useFakeTimers();
    try {
      state.haengt = schritt;
      const ende: (string | null)[] = [];
      void ablegen(settings(), Buffer.from("x")).then((grund) => ende.push(grund));
      // Den Client gibt es erst nach der Auflösung des Namens, und die läuft nicht über die vorgestellte Uhr
      await vi.waitFor(() => expect(state.calls[0]).toMatch(/^connect/));
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(ende).toEqual([erwartet]);
      expect(state.calls).toContain("close");
    } finally {
      vi.useRealTimers();
    }
  });
});
