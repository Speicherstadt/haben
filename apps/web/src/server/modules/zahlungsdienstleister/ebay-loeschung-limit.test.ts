import { describe, it, expect, vi } from "vitest";
import { loeschSchluesselClient } from "./ebay-loeschung-schluessel.ts";
describe("eBay-Schlüsselabrufe je IP", () => {
  it("begrenzt neue kid je IP, lässt andere IP zu und gibt das Fenster an der Grenze frei", async () => {
    const zeit = vi.spyOn(Date, "now").mockReturnValue(100_000);
    const request = vi.fn(async () => new Response(null, { status: 500 }));
    const client = loeschSchluesselClient(async () => ({ clientId: "test", clientSecret: "test", sandbox: true }), request as typeof fetch);
    try {
      for (let i = 0; i < 5; i++) await expect(client("key-" + i, "192.0.2.1")).rejects.toThrow("Anwendungszugang");
      await expect(client("key-sechs", "192.0.2.1")).rejects.toThrow("je IP begrenzt");
      expect(request).toHaveBeenCalledTimes(5);
      await expect(client("anderes-key", "192.0.2.2")).rejects.toThrow("Anwendungszugang");
      expect(request).toHaveBeenCalledTimes(6);
      zeit.mockReturnValue(160_000);
      await expect(client("key-sechs", "192.0.2.1")).rejects.toThrow("Anwendungszugang");
      expect(request).toHaveBeenCalledTimes(7);
    } finally {
      zeit.mockRestore();
    }
  });
});
