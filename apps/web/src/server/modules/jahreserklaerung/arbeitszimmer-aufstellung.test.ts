import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Die Jahresaufstellung des Arbeitszimmers aus Journal und Belegen (#2934), gegen Postgres. Der Prüfstein des Plans:
 * `Summe(Kosten) == figures.arbeitszimmer − jahrespauschale`, auf einem Jahr mit Storno. Dazu: Fläche und Bezeichnung kommen
 * aus den Positionen des Belegs, das PDF entsteht, und die Differenz zu einem noch offenen Beleg steht als Hinweis auf dem
 * Blatt statt still zu bleiben.
 */

function pdfText(pdf: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), "haben-az-jahr-"));
  try {
    writeFileSync(join(dir, "aufstellung.pdf"), pdf);
    return execFileSync("pdftotext", ["-layout", join(dir, "aufstellung.pdf"), "-"], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe.skipIf(!testDatabaseUrl)("Jahresaufstellung Arbeitszimmer (Postgres)", () => {
  let documents: typeof import("../belege/documents.ts");
  let cancellation: typeof import("../belege/cancellation.ts");
  let pauschalen: typeof import("../buchhaltung/pauschalen.ts");
  let annual: typeof import("./annual.ts");
  let aufstellung: typeof import("./arbeitszimmer-aufstellung.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const TODAY = "2026-01-15";
  let fileSeq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("../belege/documents.ts");
    cancellation = await import("../belege/cancellation.ts");
    pauschalen = await import("../buchhaltung/pauschalen.ts");
    annual = await import("./annual.ts");
    aufstellung = await import("./arbeitszimmer-aufstellung.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    // Der Dateiname des Belegs zählt mit, damit die Belegnummer im Test vorhersagbar bleibt
    fileSeq = 0;
    await leeren(sql)`truncate document_cancellations, vat_returns, allocations, bank_transactions, bank_imports, bank_accounts, cash_entries,
      journal_lines, journal_entries, document_splits, document_amounts, documents, pauschalen, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer, rechtsform)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'ist', 'SKR03', false, 'einzelunternehmen')`;
  });

  const flaeche = { kind: "area", business: 14_770, total: 80_420 } as const;

  /** Ein Beleg mit einer Arbeitszimmer-Position und der Entnahme darunter, 18,37 % betrieblich */
  async function arbeitszimmerBeleg(datum: string, betrieblich: number, payment: "privat" | "bank", beschreibung = "Miete Arbeitszimmer") {
    fileSeq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x53, fileSeq % 256, Math.floor(fileSeq / 256), 61]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `arbeitszimmer-${fileSeq}.jpg` });
    const steuer = Math.round((betrieblich * 19) / 100);
    const ganz = betrieblich + Math.round((betrieblich * 81_630) / 18_370);
    await documents.updateDocument(actor, id, {
      supplierName: "Hausverwaltung Muster",
      supplierUstId: "",
      invoiceNumber: `AZ-${fileSeq}`,
      documentDate: datum,
      dueDate: null,
      category: null,
      payment,
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      amounts: [{ taxRate: 1900, net: ganz, tax: Math.round((ganz * 19) / 100) }],
      positions: [
        { category: "arbeitszimmer", ownAccountId: null, taxRate: 1900, net: betrieblich, description: beschreibung, parentId: null },
        {
          category: "privatentnahme",
          ownAccountId: null,
          taxRate: 1900,
          net: ganz - betrieblich,
          tax: Math.round((ganz * 19) / 100) - steuer,
          description: "",
          parentId: 1,
          allocation: flaeche,
        },
      ],
    } as Parameters<typeof documents.updateDocument>[2]);
    await documents.bookDocument(actor, id);
    return id;
  }

  it("gleicht Summe(Kosten) mit figures.arbeitszimmer − jahrespauschale ab, auf einem Jahr mit Storno", async () => {
    // Zwei Belege, einer davon storniert: Der Storno ist eine eigene Buchung mit getauschten Seiten
    await arbeitszimmerBeleg("2025-02-10", 18_370, "privat");
    await arbeitszimmerBeleg("2025-03-10", 9_185, "privat", "Abschlag März");
    const storniert = await arbeitszimmerBeleg("2025-04-10", 5_511, "privat");
    await cancellation.cancelDocument(actor, storniert, { reason: "Doppelt erfasst" }, TODAY);
    await pauschalen.createPauschale(actor, { art: "arbeitszimmer", jahr: 2025, monate: [1, 2, 3, 4, 5, 6] }, TODAY);

    const euer = await annual.euerYear(2025);
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a).not.toBeNull();

    // Ein Zeitraum aus den gebuchten Monaten, die stornierte Zeile steht mit beiden Buchungen darin
    expect(a.zeitraeume.map((z) => z.titel)).toEqual(["Januar bis Juni"]);
    expect(a.zeitraeume[0]!.zeilen).toHaveLength(4);
    const summe = a.zeitraeume.reduce((s, z) => s + z.summeBetrieblich, 0);
    expect(summe).toBe(27_555);
    // Der Prüfstein: dieselbe Zahl wie die Anlage EÜR ohne die Pauschale
    expect(euer.figures.arbeitszimmer).toBe(90_555);
    expect(euer.jahrespauschale).toBe(63_000);
    expect(summe).toBe((euer.figures.arbeitszimmer ?? 0) - euer.jahrespauschale);
    // Der Storno geht auf null auf
    expect(a.zeitraeume[0]!.zeilen.filter((z) => z.datum === "2025-04-10").map((z) => z.betrieblich)).toEqual([5_511, -5_511]);
    // Der Abgleich geht auf, also steht kein Hinweis auf dem Blatt
    expect(a.hinweise.filter((h) => h.startsWith("Abgleich mit der Anlage EÜR"))).toEqual([]);
  });

  it("nimmt Fläche, Bezeichnung und den privaten Anteil aus den Positionen des Belegs", async () => {
    await arbeitszimmerBeleg("2025-02-10", 18_370, "privat");
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    const zeile = a.zeitraeume[0]!.zeilen[0]!;
    expect(zeile.flaeche).toEqual({ arbeitszimmer: 14.77, wohnung: 80.42, prozent: 1_837 });
    expect(zeile.bezeichnung).toBe("Miete Arbeitszimmer");
    expect(zeile.beleg).toBe("AZ-1");
    expect(zeile.konto).toBe("4288");
    expect(zeile.zeile).toBe("E6003101");
    expect(zeile.betrieblich).toBe(18_370);
    expect(zeile.privat).toBe(81_630);
    expect(a.zeitraeume[0]!.summePrivat).toBe(81_630);
  });

  it("lässt die gebuchte Pauschale nicht als Aufwand durchgehen", async () => {
    await pauschalen.createPauschale(actor, { art: "arbeitszimmer", jahr: 2025, monate: [1, 2, 3, 4, 5, 6] }, TODAY);
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    // Die Pauschale steht im Journal auf demselben Konto (4288); als Kostenzeile darf sie nicht auftauchen
    expect(a.zeitraeume[0]!.zeilen).toEqual([]);
    expect(a.pauschale).toMatchObject({ betrag: 63_000, monate: [1, 2, 3, 4, 5, 6] });
    expect(a.hinweise.join(" ")).toContain("keine Aufwendungen");
  });

  it("erzeugt das PDF mit den Summen im Text, und ein Jahr ohne Daten hat keines", async () => {
    await arbeitszimmerBeleg("2025-02-10", 18_370, "privat");
    await pauschalen.createPauschale(actor, { art: "arbeitszimmer", jahr: 2025, monate: [1, 2, 3, 4, 5, 6] }, TODAY);
    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2025, "2025-12-31"))!;
    expect(datei.filename).toBe("Jahresaufstellung-Arbeitszimmer-2025.pdf");
    expect(new TextDecoder().decode(datei.pdf.slice(0, 5))).toBe("%PDF-");
    const text = pdfText(datei.pdf);
    expect(text).toContain("Jahresaufstellung häusliches Arbeitszimmer 2025");
    expect(text).toContain("Januar bis Juni");
    expect(text).toContain("183,70");
    expect(text).toContain("14,77 von 80,42 qm");
    expect(text).toContain("18,37 %");
    expect(text).toContain("630,00");
    // Kein Blatt ohne Daten: Das Tor ist die Datenlage, nicht die Rechtsform
    expect(await aufstellung.arbeitszimmerAufstellungDatei(2024, "2025-12-31")).toBeNull();
    expect(await aufstellung.arbeitszimmerAufstellungJahr(2024)).toBeNull();
  });

  it("nennt die Differenz zur Anlage EÜR, wenn ein Beleg erst mit der Zahlung zählt", async () => {
    // payment „bank“ ohne Bankzuordnung: gebucht auf Verbindlichkeiten, in der EÜR erst mit der Zahlung (§ 11 EStG)
    await arbeitszimmerBeleg("2025-02-10", 18_370, "bank");
    const euer = await annual.euerYear(2025);
    expect(euer.figures.arbeitszimmer ?? 0).toBe(0);
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.zeitraeume[0]!.summeBetrieblich).toBe(18_370);
    const hinweis = a.hinweise.find((h) => h.startsWith("Abgleich mit der Anlage EÜR"));
    expect(hinweis).toContain("183,70 €");
    expect(hinweis).toContain("0,00 €");
  });
});
