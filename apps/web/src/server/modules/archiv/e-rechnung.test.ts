import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Die E-Rechnung in der Datei eines Altbelegs im Archiv (#3902)
describe.skipIf(!testDatabaseUrl)("E-Rechnung eines Altbelegs (Postgres, #3902)", () => {
  let modul: typeof import("./e-rechnung.ts");
  let storage: typeof import("../../storage.ts");
  let sql: postgres.Sql;
  const xml = readFileSync(new URL("../../../test-fixtures/erechnung/cii-prefixes.xml", import.meta.url));

  beforeAll(async () => {
    sql = await setupTestDb();
    modul = await import("./e-rechnung.ts");
    storage = await import("../../storage.ts");
    await leeren(sql)`truncate lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports cascade`;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function datei(mimeType: string, filename: string) {
    await storage.storeFile(xml);
    const [lauf] = await sql`insert into lexoffice_imports (status, progress) values ('fertig', '{}') returning id`;
    const [beleg] = await sql`insert into lexoffice_vouchers (lexoffice_id, import_id, type, direction, date, status, net, tax, gross, taxes, categories, raw)
      values (${filename}, ${lauf!.id}, 'salesinvoice', 'einnahme', '2025-11-03', 'paid', 100, 19, 119, '[]', '[]', '{}') returning id`;
    const sha256 = createHash("sha256").update(xml).digest("hex");
    const [file] = await sql`insert into lexoffice_voucher_files (voucher_id, role, filename, mime_type, sha256, size)
      values (${beleg!.id}, 'xml', ${filename}, ${mimeType}, ${sha256}, ${xml.byteLength}) returning id`;
    return file!.id as string;
  }

  it("zeigt die Darstellung aus dem XML", async () => {
    const ergebnis = await modul.archivERechnung(await datei("application/xml", "ar.xml"));
    expect(ergebnis.art).toBe("ansicht");
  });

  it("liest keine Bilder und nichts zu einer unbekannten Datei", async () => {
    expect(await modul.archivERechnung(await datei("image/png", "scan.png"))).toEqual({ art: "keine" });
    expect(await modul.archivERechnung("00000000-0000-4000-8000-000000000000")).toEqual({ art: "keine" });
  });
});
