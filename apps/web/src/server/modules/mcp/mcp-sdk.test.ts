import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpEndpoint, runTool, toolError } from "@speicherstadt/mcp";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";

/*
 * Der MCP-Endpunkt (@speicherstadt/mcp auf @modelcontextprotocol/server) gegen den Client des älteren TypeScript-SDK
 * (v1), ohne Datenbank: Anmelden, Werkzeuge, Eingabefehler, versteckte interne Fehler und Origin-Schutz gegen
 * DNS-Rebinding. Die echten Haben-Werkzeuge und handleMcpRequest prüft mcp.test.ts gegen Postgres.
 */

const endpoint = createMcpEndpoint({
  allowedOrigins: ["http://localhost"],
  server: () => {
    const server = new McpServer({ name: "haben", title: "Haben", version: "1.0.0" }, { instructions: "Nur lesen." });
    server.registerTool(
      "summe",
      {
        title: "Summe",
        description: "Addiert zwei Beträge",
        inputSchema: z.object({ a: z.number(), b: z.number().default(0) }),
        annotations: { title: "Summe", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      ({ a, b }) =>
        runTool(
          () => {
            if (a < 0) throw toolError("Betrag darf nicht negativ sein.");
            if (a === 999) throw new Error('relation "secret_table" does not exist');
            return { summe: a + b };
          },
          () => {},
        ),
    );
    return server;
  },
  onError: () => {},
});

const endpunkt = (input: string | URL | Request, init?: RequestInit) => endpoint(new Request(input, init));

let client: Client | undefined;
afterEach(async () => {
  await client?.close();
  client = undefined;
});

async function verbinden() {
  client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost/api/mcp"), { fetch: endpunkt }));
  return client;
}

describe("MCP-Server mit dem Client des SDK", () => {
  it("verbindet sich und kennt Name, Anweisungen und Werkzeuge", async () => {
    const c = await verbinden();
    expect(c.getServerVersion()).toEqual({ name: "haben", title: "Haben", version: "1.0.0" });
    expect(c.getInstructions()).toBe("Nur lesen.");
    expect(c.getServerCapabilities()).toMatchObject({ tools: {} });
    const { tools } = await c.listTools();
    expect(tools).toEqual([
      expect.objectContaining({
        name: "summe",
        title: "Summe",
        annotations: expect.objectContaining({ readOnlyHint: true }),
        inputSchema: expect.objectContaining({ type: "object", required: ["a"] }),
      }),
    ]);
    await expect(c.ping()).resolves.toEqual({});
  });

  it("ruft Werkzeuge auf, zeigt toolError, verbirgt interne Fehler und meldet unbekannte Werkzeuge oder Methoden", async () => {
    const c = await verbinden();
    expect(await c.callTool({ name: "summe", arguments: { a: 1.5, b: 2 } })).toMatchObject({
      content: [{ type: "text", text: '{"summe":3.5}' }],
    });
    const falsch = await c.callTool({ name: "summe", arguments: { a: "eins" } });
    expect(falsch.isError).toBe(true);
    const fachlich = await c.callTool({ name: "summe", arguments: { a: -1 } });
    expect(fachlich).toMatchObject({ isError: true, content: [{ type: "text", text: "Betrag darf nicht negativ sein." }] });
    const intern = await c.callTool({ name: "summe", arguments: { a: 999 } });
    expect(intern).toMatchObject({ isError: true, content: [{ type: "text", text: "Internal error" }] });
    expect(JSON.stringify(intern)).not.toContain("secret_table");
    await expect(c.callTool({ name: "gibtsnicht", arguments: {} })).rejects.toThrow(/gibtsnicht/);
    await expect(c.listResources()).rejects.toThrow(/Method not found/);
  });

  it("Angriff: DNS-Rebinding mit fremdem Origin oder anderem Schema wird mit 403 abgelehnt", async () => {
    const request = (origin: string) =>
      new Request("http://localhost/api/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Origin: origin,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", params: {} }),
      });
    expect((await endpoint(request("https://evil.example"))).status).toBe(403);
    expect((await endpoint(request("https://localhost"))).status).toBe(403);
    expect((await endpoint(request("http://localhost"))).status).toBe(200);
  });
});
