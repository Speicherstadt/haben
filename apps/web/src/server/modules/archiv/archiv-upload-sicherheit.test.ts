import { zipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Sicherheitsprüfung zu #2593: Entpack-Budget über mehrere ZIPs eines Uploads.
 */

/**
 * ZIP mit je einem Byte Inhalt, dessen Verzeichnis die angegebenen entpackten Größen nennt (wie in
 * packages/import/src/lexoffice/web/web.test.ts). `unzipBegrenzt` prüft das Budget anhand dieser Angaben vor dem Entpacken.
 */
function angeblichGross(sizes: Record<string, number>): Uint8Array {
  const zip = zipSync(Object.fromEntries(Object.keys(sizes).map((name) => [name, new Uint8Array(1)])));
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocdAt = zip.length - 22;
  let at = view.getUint32(eocdAt + 16, true);
  for (let i = 0; i < view.getUint16(eocdAt + 10, true); i++) {
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
    view.setUint32(at + 24, sizes[name]!, true);
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return zip;
}

/** FastBill-DATEV-ZIP mit echtem Manifest und einem CSV-Eintrag, dessen Verzeichnis eine große entpackte Größe nennt */
function fastbillAngeblichGross(datei: string, size: number): Uint8Array {
  const manifest = new TextEncoder().encode(JSON.stringify({ format: "haben-fastbill-datev", jahre: [{ jahr: 2025, datei }] }));
  const zip = zipSync({ "manifest.json": manifest, [datei]: new Uint8Array(1) });
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocdAt = zip.length - 22;
  let at = view.getUint32(eocdAt + 16, true);
  for (let i = 0; i < view.getUint16(eocdAt + 10, true); i++) {
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
    if (name === datei) view.setUint32(at + 24, size, true);
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return zip;
}

describe.skipIf(!testDatabaseUrl)("Sicherheit #2593: Archiv-Upload mit mehreren ZIPs", () => {
  let uploads: typeof import("./archiv-upload.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const dateien = async () => sql`select filename from archive_files order by filename`;

  beforeAll(async () => {
    sql = await setupTestDb();
    uploads = await import("./archiv-upload.ts");
  }, 30_000);

  beforeEach(async () => {
    await leeren(sql)`truncate archive_files cascade`;
  });

  afterAll(async () => {
    await sql?.end();
  });

  it("teilt das Entpack-Budget über mehrere ZIPs eines Uploads, statt jeder ZIP ein eigenes Budget zu geben", async () => {
    // Zwei kleine ZIPs (zusammen unter 1 KB gepackt, gemeinsames Budget ~64 MiB), die je 40 MiB angeben:
    // einzeln unter der Grenze, zusammen darüber (bis zu 50 Dateien je Upload erlaubt).
    const MiB = 1024 * 1024;
    const teil1 = angeblichGross({ "DTVF_1.csv": 40 * MiB });
    const teil2 = angeblichGross({ "DTVF_2.csv": 40 * MiB });
    const ergebnis = await uploads.archiveUploads(
      actor,
      [
        { filename: "teil-1.zip", bytes: teil1 },
        { filename: "teil-2.zip", bytes: teil2 },
      ],
      { kind: "sonstiges", year: 2025, note: "" },
    );
    expect(ergebnis.some((r) => r.filename === "teil-2.zip" && /entpackt viel größer/.test(r.error ?? ""))).toBe(true);
    expect(await dateien()).toEqual([]);
  });

  it("teilt das Entpack-Budget auch mit einer FastBill-DATEV-ZIP im selben Upload", async () => {
    const MiB = 1024 * 1024;
    const teil1 = angeblichGross({ "DTVF_1.csv": 40 * MiB });
    const fastbill = fastbillAngeblichGross("2025.csv", 40 * MiB);
    const ergebnis = await uploads.archiveUploads(
      actor,
      [
        { filename: "teil-1.zip", bytes: teil1 },
        { filename: "fastbill.zip", bytes: fastbill },
      ],
      { kind: "sonstiges", year: 2025, note: "" },
    );
    expect(ergebnis.some((r) => r.filename === "fastbill.zip" && /entpackt viel größer/.test(r.error ?? ""))).toBe(true);
    expect(await dateien()).toEqual([]);
  });
});
