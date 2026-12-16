import { beforeAll, describe, expect, it } from "vitest";

/*
 * Die Eingabe-Schemata der Server-Funktionen (bank.ts) kennen die Arten „Mahngebühren/Verzugszinsen an Lieferanten“ (#610);
 * die Postgres-Tests rufen allocateIn/allocateSplitIn mit fertigen Objekten auf und gehen an der Validierung vorbei.
 * Ohne Datenbank: die Schemas werden nur geprüft, nie gegen eine Verbindung benutzt.
 */

const transactionId = "4c1a2b3d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const documentId = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

describe("Zuordnungs-Schemata: neue Arten an Lieferanten", () => {
  let bank: typeof import("./allocation.ts");
  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: "postgres://x:x@localhost:1/x",
      BETTER_AUTH_SECRET: "x".repeat(32),
      BETTER_AUTH_URL: "http://localhost:3000",
      HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
    });
    bank = await import("./allocation.ts");
  });

  for (const kind of ["mahngebuehrGezahlt", "verzugszinsGezahlt"] as const) {
    it(`${kind}: Zuordnung und Teil einer Aufteilung sind gültig`, () => {
      expect(bank.allocationSchema.safeParse({ kind, transactionId, amount: -1234 }).success).toBe(true);
      const split = {
        transactionId,
        parts: [
          { kind: "document", documentId, amount: -9290 },
          { kind, amount: -300 },
        ],
      };
      expect(bank.splitSchema.safeParse(split).success).toBe(true);
    });
  }
  it("eine unbekannte Art bleibt ungültig", () => {
    expect(bank.allocationSchema.safeParse({ kind: "mahngebuehrErfunden", transactionId, amount: -1 }).success).toBe(false);
  });
});
