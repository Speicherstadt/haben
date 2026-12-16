import { beforeAll, describe, expect, it } from "vitest";

/*
 * Das Konto-Schema prüft die IBAN wie das Zahlungskonto (ISO 13616, Prüfziffer); die Postgres-Tests legen Konten mit
 * gültigen IBANen an und gehen an der Ablehnung vorbei. Ohne Datenbank: das Schema wird nur geprüft, nie benutzt.
 */

describe("Konto-Schema: IBAN-Prüfziffer", () => {
  let bank: typeof import("./accounts.ts");
  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: "postgres://x:x@localhost:1/x",
      BETTER_AUTH_SECRET: "x".repeat(32),
      BETTER_AUTH_URL: "http://localhost:3000",
      HABEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
    });
    bank = await import("./accounts.ts");
  });

  it("lehnt eine IBAN mit falscher Prüfziffer ab, eine gültige nimmt es und normalisiert sie", () => {
    expect(() => bank.accountSchema.parse({ name: "Girokonto", iban: "DE00370400440532013000" })).toThrow(/IBAN ist ungültig \(Prüfziffer oder Länge\)/);
    expect(bank.accountSchema.parse({ name: "Girokonto", iban: "de89 3704 0044 0532 0130 00" }).iban).toBe("DE89370400440532013000");
  });
});
