import { unzipSync } from "fflate";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { altbestandSchreiben, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

// Keine KI-Auslesung im Test
vi.mock("../belege/extraction.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../belege/extraction.ts")>()),
  extractionAvailable: () => false,
}));

/*
 * Jahresarchiv: Positionen der Belege in belege/positionen.csv und der Privatanteil in belege.csv, wenn er eine eigene
 * Position ist. Alle Daten sind erfunden.
 */

const text = (bytes: Uint8Array | undefined) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes).replace(/^﻿/, "");

const tabelle = (bytes: Uint8Array | undefined): Record<string, string>[] => {
  const [kopf = "", ...zeilen] = text(bytes).split("\r\n").filter(Boolean);
  const header = kopf.split(";");
  return zeilen.map((line) => Object.fromEntries(line.split(";").map((cell, i) => [header[i]!, cell])));
};

describe.skipIf(!testDatabaseUrl)("Jahresarchiv mit Belegpositionen (Postgres)", () => {
  let sql: postgres.Sql;
  let belege: Record<string, string>[];
  let positionen: Record<string, string>[];
  let indexXml: string;
  const actor = "test-user";

  beforeAll(async () => {
    sql = await setupTestDb();
    const documents = await import("../belege/documents.ts");
    const konten = await import("../eigene-konten/index.ts");
    const kostenstellen = await import("../kostenstellen/index.ts");
    const stammdaten = await import("../stammdaten/index.ts");
    const exporter = await import("./export.ts");

    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'ist', 'SKR03')`;
    const mobil = await konten.createOwnAccount(actor, { account: "4998", name: "Telefon: Mobil", parentCategory: "telefon" });
    const kost1Id = await kostenstellen.createCostCenter(actor, { dimension: "kost1", code: "BUERO", name: "Büro" });
    const kost2Id = await kostenstellen.createCostCenter(actor, { dimension: "kost2", code: "P7", name: "Projekt 7" });
    await stammdaten.storeExchangeRates(actor, [{ currency: "USD", month: "2026-09", rate: "2" }], "bmf");

    let seq = 0;
    const entwurf = async (supplier: string, extra: Record<string, unknown>) => {
      seq++;
      const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, seq, 9, 2, 3, 0xff, 0xd9]);
      const { id } = await documents.uploadDocument(actor, { bytes, filename: `beleg-${seq}.jpg` });
      await documents.updateDocument(actor, id, {
        supplierName: supplier,
        supplierUstId: "",
        invoiceNumber: `R-${seq}`,
        documentDate: "2026-09-15",
        dueDate: null,
        payment: "privat",
        note: "",
        amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
        ...extra,
      } as never);
      return id;
    };
    const beleg = async (supplier: string, extra: Record<string, unknown>) => documents.bookDocument(actor, await entwurf(supplier, extra));

    await beleg("Mobilfunk Nord", {
      positions: [
        { category: "buero", taxRate: 1900, net: 2_000, description: "Papier" },
        { category: "telefon", ownAccountId: mobil, kost1Id, kost2Id, taxRate: 1900, net: 6_000, description: "Tarif M" },
        { category: "privatentnahme", taxRate: 1900, net: 2_000, tax: 380, parentId: 2 },
      ],
    });
    await beleg("Ohne Privatanteil", { positions: [{ category: "buero", taxRate: 1900, net: 10_000 }] });
    await beleg("Ganz privat", { positions: [{ category: "privatentnahme", taxRate: 1900, net: 10_000 }] });
    await beleg("Overseas Hosting", {
      currency: "USD",
      amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 10_000, originalTax: 1_900 }],
      positions: [
        { category: "software", taxRate: 1900, net: 7_000, description: "Server" },
        { category: "software", taxRate: 1900, net: 3_000, description: "Backup" },
      ],
    });
    // Aufteilung aus dem früheren Formular: mehrere Positionen je Satz ohne ihr Netto laut Beleg
    const aufteilung = await entwurf("Aufteilung Overseas", {
      currency: "USD",
      amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 10_000, originalTax: 1_900 }],
      positions: [
        { category: "telefon", taxRate: 1900, net: 7_500 },
        { category: "privatentnahme", taxRate: 1900, net: 2_500, parentId: 1 },
      ],
    });
    await sql`update document_splits set original_net = null where document_id = ${aufteilung}`;
    // Kosten 100,00 € und 20,00 € Vorauszahlung: Gebucht wird nur die Differenz, die Positionen sind die Aufstellung der Kosten
    await beleg("Hausverwaltung Süd", {
      amounts: [{ taxRate: 0, net: 8_000, tax: 0 }],
      positions: [{ category: "miete", taxRate: 0, net: 10_000, description: "Heizung" }],
      abrechnung: { aufwand: 10_000, zahlungen: [2_000], saldo: 8_000, kostensumme: 10_000, betrag: 8_000 },
    });
    // Eine archivierte Kostenstelle bleibt am Beleg und im Archiv lesbar
    await kostenstellen.setCostCenterArchived(actor, kost2Id, true);

    // Altbestand: Kategorie und Privatanteil am Beleg, keine Zeilen in document_splits
    const altbestand = async (supplier: string, extra: Record<string, unknown>) => {
      const id = await entwurf(supplier, extra);
      await sql`delete from document_splits where document_id = ${id}`;
      await altbestandSchreiben(sql, (tx) => tx`update documents set category = 'telefon', private_share = 40 where id = ${id}`);
    };
    await altbestand("Altbestand KG", { positions: [{ category: "telefon", taxRate: 1900, net: 10_000 }] });
    await altbestand("Altbestand Overseas", {
      currency: "USD",
      amounts: [{ taxRate: 1900, net: 0, tax: 0, originalNet: 10_000, originalTax: 1_900 }],
      positions: [{ category: "telefon", taxRate: 1900, net: 10_000 }],
    });
    await altbestand("Altbestand zwei Sätze", {
      currency: "USD",
      amounts: [
        { taxRate: 1900, net: 0, tax: 0, originalNet: 10_000, originalTax: 1_900 },
        { taxRate: 700, net: 0, tax: 0, originalNet: 4_000, originalTax: 280 },
      ],
      positions: [
        { category: "telefon", taxRate: 1900, net: 10_000 },
        { category: "telefon", taxRate: 700, net: 4_000 },
      ],
    });

    const chunks: Uint8Array[] = [];
    for await (const chunk of exporter.exportYear(2026, new Date("2026-10-02T10:00:00Z"))) chunks.push(chunk);
    const files = unzipSync(Buffer.concat(chunks));
    belege = tabelle(files["belege/belege.csv"]);
    positionen = tabelle(files["belege/positionen.csv"]);
    indexXml = text(files["index.xml"]);
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  const privatanteil = (lieferant: string) => belege.find((r) => r.Lieferant === lieferant)!["Privatanteil %"];
  const von = (lieferant: string) => positionen.filter((p) => p.Lieferant === lieferant);

  it("belege.csv nennt den Privatanteil nur, wo der Prozentsatz feststeht", () => {
    expect(privatanteil("Ohne Privatanteil")).toBe("0");
    expect(privatanteil("Ganz privat")).toBe("100");
    expect(privatanteil("Altbestand KG")).toBe("40");
    // Der Anteil ist eine Position mit Betrag; ein Prozentsatz ist nicht gespeichert
    expect(privatanteil("Mobilfunk Nord")).toBe("");
  });

  it("positionen.csv nennt je Position Beschreibung, Kontierung, Netto, Steuer und Kostenstellen", () => {
    expect(von("Mobilfunk Nord")[1]).toEqual({
      Datum: "2026-09-15",
      Lieferant: "Mobilfunk Nord",
      Rechnungsnummer: "R-1",
      Position: "2",
      "Gehört zu Position": "",
      Kategorie: "telefon",
      "Eigenes Konto": "4998",
      Beschreibung: "Tarif M",
      "Steuersatz %": "19,00",
      Netto: "60,00",
      Steuer: "11,40",
      Währung: "EUR",
      "Netto in Währung": "",
      KOST1: "BUERO",
      KOST2: "P7",
      Abrechnung: "nein",
      "Beleg-ID": belege.find((r) => r.Lieferant === "Mobilfunk Nord")!.ID,
    });
  });

  it("der Privatanteil steht mit Netto, Steuer und seiner Ausgangsposition darin", () => {
    expect(von("Mobilfunk Nord").map((p) => [p.Position, p["Gehört zu Position"], p.Kategorie, p.Netto, p.Steuer])).toEqual([
      ["1", "", "buero", "20,00", "3,80"],
      ["2", "", "telefon", "60,00", "11,40"],
      ["3", "2", "privatentnahme", "20,00", "3,80"],
    ]);
  });

  it("bei Fremdwährung steht das Netto laut Beleg neben dem in Euro", () => {
    expect(von("Overseas Hosting").map((p) => [p.Beschreibung, p.Netto, p.Steuer, p.Währung, p["Netto in Währung"]])).toEqual([
      ["Server", "35,00", "6,65", "USD", "70,00"],
      ["Backup", "15,00", "2,85", "USD", "30,00"],
    ]);
  });

  it("bei Fremdwährung bleibt das Netto laut Beleg leer, wenn es nur für mehrere Positionen zusammen bekannt ist", () => {
    expect(von("Aufteilung Overseas").map((p) => [p.Netto, p["Netto in Währung"]])).toEqual([
      ["37,50", ""],
      ["12,50", ""],
    ]);
  });

  it("Altbestand ohne gespeicherte Positionen steht mit einer Zeile je Steuersatz darin", () => {
    expect(von("Altbestand KG").map((p) => [p.Position, p.Kategorie, p.Netto, p.Steuer])).toEqual([["1", "telefon", "100,00", "19,00"]]);
    expect(von("Altbestand Overseas").map((p) => [p.Netto, p.Währung, p["Netto in Währung"]])).toEqual([["50,00", "USD", "100,00"]]);
    expect(von("Altbestand zwei Sätze").map((p) => [p["Steuersatz %"], p["Netto in Währung"]])).toEqual([
      ["19,00", "100,00"],
      ["7,00", "40,00"],
    ]);
  });

  it("kennzeichnet Positionen einer Abrechnung über einen Zeitraum, gebucht ist die Differenz am Beleg", () => {
    expect(von("Hausverwaltung Süd").map((p) => [p.Beschreibung, p.Netto, p.Abrechnung])).toEqual([["Heizung", "100,00", "ja"]]);
    expect(belege.find((r) => r.Lieferant === "Hausverwaltung Süd")!.Netto).toBe("80,00");
  });

  it("sonst ergeben die Positionen je Beleg Netto und Steuer der belege.csv", () => {
    const cent = (betrag: string) => Math.round(Number(betrag.replace(",", ".")) * 100);
    const summe = (id: string, spalte: string) => positionen.filter((p) => p["Beleg-ID"] === id).reduce((s, p) => s + cent(p[spalte]!), 0);
    expect(belege).toHaveLength(9);
    for (const b of belege.filter((r) => r.Lieferant !== "Hausverwaltung Süd"))
      expect([summe(b.ID!, "Netto"), summe(b.ID!, "Steuer")], b.Lieferant).toEqual([cent(b.Netto!), cent(b.Vorsteuer!)]);
  });

  it("index.xml beschreibt positionen.csv mit Beträgen als Numeric", () => {
    const teil = indexXml.slice(indexXml.indexOf("<URL>belege/positionen.csv</URL>"));
    expect(teil.slice(0, teil.indexOf("</Table>"))).toMatch(/<Name>Netto<\/Name>\s*<Numeric>/);
  });
});
