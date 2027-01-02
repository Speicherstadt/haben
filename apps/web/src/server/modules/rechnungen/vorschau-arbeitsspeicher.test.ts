import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/* Vorschau und Musteransicht, wenn das Betriebssystem den Render-Prozess aus Speichermangel beendet. Alle Daten sind erfunden. */

vi.mock("@haben/dokumente/prozess-speicher", () => ({
  belegterSpeicher: async (pid: number) => {
    process.kill(pid, "SIGKILL");
    return 0;
  },
}));

describe.skipIf(!testDatabaseUrl)("Vorschau ohne genug Arbeitsspeicher (Postgres)", () => {
  let sql: Awaited<ReturnType<typeof setupTestDb>>;

  beforeAll(async () => {
    sql = await setupTestDb();
    await leeren(sql)`truncate company, beleg_layouts, letterhead_profiles cascade`;
    await sql`insert into company (id, name, strasse, plz, ort) values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg')`;
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  it("die Musteransicht nennt den Arbeitsspeicher wie eine überschrittene Speichergrenze", async () => {
    const { layoutMuster } = await import("./layout-muster.ts");
    await expect(layoutMuster({ kind: "eingebaut", id: "standard" }, { logoSize: "l" })).rejects.toThrow(/Arbeitsspeicher/);
  }, 60_000);

  it("die Vorschau des Formulars nennt ihn auch", async () => {
    const { documentPreview, documentPreviewSchema } = await import("./document-preview.ts");
    const eingabe = documentPreviewSchema.parse({
      kind: "rechnung",
      number: "2026-001",
      issueDate: "2026-11-02",
      dueDate: "2026-11-16",
      validUntil: null,
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      contactId: null,
      buyerOrderReference: "",
      sellerOrderReference: "",
      despatchAdviceReference: "",
      lines: [{ description: "Beratung", itemNumber: "B-1", quantity: 2000, unit: "Std.", unitPrice: 10000, taxRate: 1900 }],
      discount: null,
      plan: [],
      intro: "",
      note: "",
      taxTreatment: "regulaer",
      exemptionReason: "",
      priceMode: "netto",
      language: "de",
      variant: null,
      corrects: null,
      currency: "EUR",
      skonto: [],
      sepaMandateId: null,
      design: {},
    });
    await expect(documentPreview(eingabe)).rejects.toThrow(/Arbeitsspeicher/);
  }, 60_000);
});
