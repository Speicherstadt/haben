import { describe, expect, it, vi } from "vitest";
import { testDatabaseUrl } from "../test-db.ts";
import { actor, umgebung } from "../modules/auswertungen/test-korrektur-ausbuchung.ts";

// Die Serverfunktionen ohne Start-Laufzeit: Der Handler wird direkt aufgerufen
vi.mock("@tanstack/react-start", () => {
  const fn = () => {
    const kette = { middleware: () => kette, validator: () => kette, handler: (h: unknown) => h };
    return kette;
  };
  return { createServerFn: fn };
});
vi.mock("../middleware.ts", () => ({ authMiddleware: {} }));

describe.skipIf(!testDatabaseUrl)("Kreditkarte mit IBAN in den Kontoauswahlen (Postgres, #2615)", () => {
  const u = umgebung();
  const aufrufen = async (fn: unknown) => (fn as () => Promise<Record<string, { name: string }[]>>)();

  it("steht weder beim Finanzamt noch als Auftraggeber- oder Gläubigerkonto zur Wahl", async () => {
    await u.bank.createAccount(actor, { name: "Firmenkarte", purpose: "kreditkarte", iban: "DE02120300000000202051" });
    const sepa = await import("./sepa.ts");
    const finanzamt = await import("./finanzamt.ts");
    const namen = (konten: { name: string }[]) => konten.map((k) => k.name);
    expect(namen((await aufrufen(finanzamt.getFinanzamt)).konten!)).toEqual(["Geschäftskonto"]);
    expect(namen((await aufrufen(sepa.getTransferPage)).accounts!)).toEqual(["Geschäftskonto"]);
    expect(namen((await aufrufen(sepa.getDirectDebitPage)).accounts!)).toEqual(["Geschäftskonto"]);
  });
});
