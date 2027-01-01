import type postgres from "postgres";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import type { DocumentInput } from "./beleg-schema.ts";

/* Speichergrenze beim Bewirtungsbeleg. Der Messwert kommt aus dem Test. Alle Daten sind erfunden. */

/** So viel belegt gemessen ein Foto mit 64 Megapixeln und Transparenz, mehr lässt bildflaeche.ts nicht zu */
vi.mock("@haben/dokumente/prozess-speicher", () => ({ belegterSpeicher: async () => 1641 * 1024 * 1024 }));

/** Ein roter Punkt */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const actor = "test-user";
let sql: postgres.Sql | undefined;

beforeAll(async () => {
  if (!testDatabaseUrl) return;
  sql = await setupTestDb();
  await leeren(sql)`truncate audit_log, audit_chain, seals, document_hospitality, document_splits, document_amounts, documents, company cascade`;
  await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer)
    values (1, 'Mustermann IT', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'ist', 'SKR03', false)`;
  await sql`insert into "user" (id, name, email, email_verified, created_at, updated_at) values (${actor}, 'Max Mustermann', 'max@example.com', true, now(), now())
    on conflict (id) do nothing`;
}, 30_000);

afterAll(() => sql?.end());

it.skipIf(!testDatabaseUrl)(
  "setzt das größte erlaubte Foto in den Bewirtungsbeleg (Postgres)",
  async () => {
    const belege = await import("./index.ts");
    const { hospitalityVoucherFile } = await import("./bewirtungsbeleg.ts");
    const { id } = await belege.uploadDocument(actor, { bytes: PNG, filename: "rechnung.png" });
    await belege.updateDocument(actor, id, {
      supplierName: "Gasthaus Zur Linde",
      supplierUstId: "",
      invoiceNumber: "2026-1187",
      documentDate: "2026-09-10",
      dueDate: null,
      payment: "bank",
      note: "",
      amounts: [],
      positions: [{ category: "bewirtung", taxRate: 1900, net: 7_000, description: "Speisen" }],
    } as unknown as DocumentInput);
    const version = (await belege.getDocument(id))!.document.updatedAt.toISOString();
    const angaben = { occasion: "Projektstart", participants: ["Max Mustermann", "Erika Beispiel"], place: "Gasthaus Zur Linde", day: "2026-09-10" };
    await belege.confirmHospitality(actor, id, { ...angaben, version, gesehen: null });
    expect(await hospitalityVoucherFile(id)).toMatchObject({ vollstaendig: true });
  },
  60_000,
);
