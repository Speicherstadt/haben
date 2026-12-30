import type { LookupFunction } from "node:net";
import type { ImapFlow } from "imapflow";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MailSettingsRow } from "./transport.ts";

/** Je Name die Antworten der Auflösung nacheinander; die letzte bleibt */
const { names } = vi.hoisted(() => ({ names: new Map<string, string[][]>() }));
vi.mock("node:dns/promises", () => ({
  lookup: async (host: string) => {
    const answers = names.get(host) ?? [];
    const addresses = answers.length > 1 ? answers.shift()! : answers[0];
    if (!addresses) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
    return addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  },
}));
vi.mock("../../crypto.ts", () => ({ decrypt: () => new TextEncoder().encode("geheim") }));

const { connectImap, imapClient } = await import("./imap-client.ts");

const settings = (patch: object = {}) =>
  ({ host: "smtp.example.de", imapHost: "", username: "max", ciphertext: new Uint8Array([1]), ...patch }) as unknown as MailSettingsRow;

/** Adressen, mit denen sich der Client verbände */
const addressesOf = async (client: ImapFlow) => {
  const { lookup } = (client as unknown as { options: { tls: { lookup: LookupFunction } } }).options.tls;
  return new Promise((resolve, reject) => lookup("egal", { all: true }, (error, addresses) => (error ? reject(error) : resolve(addresses))));
};

// Die Ablage in „Gesendet“ und die Suche nach Zustellberichten (#4222) nehmen denselben Zugang
describe("Zugang zum Postfach des Versands: verbunden wird mit der geprüften Adresse", () => {
  beforeEach(() => names.clear());

  it("löst den Namen nur einmal auf", async () => {
    names.set("imap.example.de", [["192.0.2.5", "2001:db8::5"], ["169.254.169.254"]]);
    expect(await addressesOf(await imapClient(settings()))).toEqual([
      { address: "192.0.2.5", family: 4 },
      { address: "2001:db8::5", family: 6 },
    ]);
  });

  it.each([
    ["ein abgeleiteter Name", {}],
    ["ein eingetragener Name", { imapHost: "mail.example.de" }],
    ["eine eingetragene Adresse", { imapHost: "169.254.169.254" }],
  ])("lehnt ab, was auf eine gesperrte Adresse zeigt: %s", async (_, patch) => {
    for (const name of ["imap.example.de", "mail.example.de"]) names.set(name, [["192.0.2.5", "169.254.169.254"]]);
    await expect(imapClient(settings(patch))).rejects.toThrow("Gesperrte Adresse: 169.254.169.254");
  });

  it("scheitert bei einem unbekannten Namen erst beim Verbinden", async () => {
    await expect(connectImap(await imapClient(settings()))).rejects.toThrow("ENOTFOUND");
  });

  it("nennt den Grund, wenn keine Adresse erreichbar war", async () => {
    const refused = Object.assign(new Error("connect ECONNREFUSED 192.0.2.5:993"), { code: "ECONNREFUSED" });
    const client = await imapClient(settings());
    vi.spyOn(client, "connect").mockRejectedValue(new AggregateError([new Error("weg"), refused]));
    await expect(connectImap(client)).rejects.toBe(refused);
  });
});
