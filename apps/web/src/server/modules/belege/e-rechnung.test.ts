import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { belegPdf } from "../../testdaten/beleg-pdf.ts";
import { pdfWithXml } from "../../test-pdf.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Darstellung der E-Rechnung eines Belegs aus der abgelegten Datei (#3902)
describe.skipIf(!testDatabaseUrl)("E-Rechnung eines Belegs (Postgres, #3902)", () => {
  let documents: typeof import("./documents.ts");
  let modul: typeof import("./e-rechnung.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const xml = readFileSync(new URL("../../../test-fixtures/erechnung/cii-prefixes.xml", import.meta.url), "utf8");
  const bytes = (text: string) => new TextEncoder().encode(text);

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    modul = await import("./e-rechnung.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate documents, contact_versions, contacts cascade`;
  });

  const hochladen = async (inhalt: Uint8Array, filename: string) => (await documents.uploadDocument(actor, { bytes: inhalt, filename })).id;

  it("zeigt reines XML und das XML aus einem ZUGFeRD-PDF", async () => {
    for (const id of [await hochladen(bytes(xml), "re.xml"), await hochladen(await pdfWithXml(xml), "re.pdf")]) {
      const ergebnis = await modul.belegERechnung(id);
      expect(ergebnis?.art).toBe("ansicht");
      expect(JSON.stringify(ergebnis)).toContain("Rechnungsnummer");
    }
  });

  it("unterscheidet PDF ohne E-Rechnung, fehlenden Beleg und zu großes XML", async () => {
    expect(await modul.belegERechnung(await hochladen(belegPdf(["Nur Text"]), "leer.pdf"))).toEqual({ art: "keine" });
    expect(await modul.belegERechnung("00000000-0000-4000-8000-000000000000")).toBeNull();
    const gross = xml.replace(/(<\/[\w:]*CrossIndustryInvoice>)/, `${"<a/>".repeat(500_001)}$1`);
    expect(await modul.belegERechnung(await hochladen(bytes(gross), "gross.xml"))).toEqual({ art: "zu_gross" });
  }, 60_000);

  it("nennt ein lesbares XML, das keine Rechnung ist, nicht unlesbar", async () => {
    const kontoauszug = '<?xml version="1.0"?><Document><BkToCstmrStmt><Stmt><Id>1</Id></Stmt></BkToCstmrStmt></Document>';
    expect(await modul.belegERechnung(await hochladen(bytes(kontoauszug), "auszug.xml"))).toEqual({ art: "keine" });
    expect(await modul.belegERechnung(await hochladen(bytes("<Invoice><ID>1</Invoice>"), "kaputt.xml"))).toEqual({ art: "unlesbar" });
  });

  it("zeigt für ZUGFeRD 1.0 keine Darstellung, das PDF bleibt", async () => {
    const alt = "<CrossIndustryDocument><HeaderExchangedDocument><ID>471102</ID></HeaderExchangedDocument></CrossIndustryDocument>";
    expect(await modul.belegERechnung(await hochladen(bytes(alt), "alt.xml"))).toEqual({ art: "keine" });
  });

  it("liefert Anhänge Byte für Byte und nur vorhandene", async () => {
    const anhang =
      '<a:AdditionalReferencedDocument><a:IssuerAssignedID>A1</a:IssuerAssignedID><a:TypeCode>916</a:TypeCode><a:AttachmentBinaryObject mimeCode="text/html" filename="nachweis.html">PGI+eDwvYj4=</a:AttachmentBinaryObject></a:AdditionalReferencedDocument>';
    const mit = xml.replace(/(<\/a:ApplicableHeaderTradeAgreement>)/, `${anhang}$1`);
    expect(mit).not.toBe(xml);
    const id = await hochladen(bytes(mit), "mit-anhang.xml");
    const datei = await modul.belegAnhang(id, 0);
    expect([datei?.filename, new TextDecoder().decode(datei?.bytes)]).toEqual(["nachweis.html", "<b>x</b>"]);
    expect(await modul.belegAnhang(id, 1)).toBeNull();
  });
});
