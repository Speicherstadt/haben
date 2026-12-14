import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EREIGNIS_ARTEN } from "./arten.ts";

/*
 * Ereignisnamen sind Vertrag mit Empfängern wie dem n8n-Node: Innerhalb von v1 kommen nur welche dazu (docs/api.md, Webhooks).
 * Die Tabelle in der Doku nennt jede Art genau einmal; eine Art im Code ohne Doku oder umgekehrt fällt hier auf.
 */
describe("Ereignisarten der Webhooks", () => {
  it("stehen genau so in der Tabelle von docs/api.md", () => {
    const doku = readFileSync(new URL("../../../../../../docs/api.md", import.meta.url), "utf8");
    const abschnitt = doku.slice(doku.indexOf("## Webhooks"), doku.indexOf("### Signatur prüfen"));
    const zeilen = abschnitt.split("\n").filter((zeile) => zeile.startsWith("| `"));
    const genannt = zeilen.flatMap((zeile) => [...zeile.split("|")[1]!.matchAll(/`([a-z]+\.[a-z]+)`/g)].map((m) => m[1]));
    expect(genannt.sort()).toEqual([...EREIGNIS_ARTEN].sort());
  });
});
