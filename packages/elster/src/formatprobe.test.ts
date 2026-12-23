import { describe, expect, it } from "vitest";
import { FakeElsterClient } from "./fake-client.ts";
import { checkFormats, formatProben } from "./formatprobe.ts";
import { datenartVersionFromXml, hasTestmerker } from "./xml.ts";

const input = { datenlieferant: "Test", herstellerId: "74931", produktVersion: "0.1.0" };

describe("Formatprüfung", () => {
  it("baut je Nachricht eine Probe wie beim echten Senden", () => {
    const proben = formatProben(input);
    expect(proben.map((p) => datenartVersionFromXml(p.xml))).toEqual(["PostfachAnfrage_32", "PostfachBestaetigung_32"]);
    expect(proben.every((p) => !hasTestmerker(p.xml))).toBe(true);
  });

  it("validiert jede Probe einzeln", async () => {
    const results = await checkFormats(new FakeElsterClient(), input);
    expect(results).toHaveLength(2);
    expect(results.every((r) => r.ok)).toBe(true);
  });
});
