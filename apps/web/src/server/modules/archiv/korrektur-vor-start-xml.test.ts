import { readEInvoice } from "@haben/dokumente";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, datei, firma, korrekturdatum, korrekturVorStartUmgebung, m } from "./test-korrektur-vor-start.ts";

describe.skipIf(!testDatabaseUrl)("Unbezahlte Korrektur vor dem Start als reine XML ablegen (Postgres, #4203)", () => {
  korrekturVorStartUmgebung();

  it("legt die XML-Datei wie das PDF im Archiv ab", async () => {
    await firma({ kontenrahmen: "SKR03", versteuerung: "soll" });
    const { xml } = (await readEInvoice(await datei()))!;
    const file = { bytes: new TextEncoder().encode(xml), filename: "SHOP-S-1042.xml", mimeType: "application/xml" };
    await m.archiv.archiveKorrekturVorStart(actor, { number: "SHOP-S-1042", issueDate: korrekturdatum }, file, null);
    expect(await m.sql`select filename from archive_files`).toEqual([{ filename: "SHOP-S-1042.xml" }]);
  }, 60_000);
});
