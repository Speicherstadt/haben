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
 * aus den Positionen des Belegs, je Fläche entsteht ein Abschnitt von der ersten bis zur letzten Buchung (#3000), das PDF
 * entsteht, und die Differenz zu einem noch offenen Beleg steht als Hinweis auf dem Blatt statt still zu bleiben.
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

  const flaeche = { kind: "area", business: 16_000, total: 48_000 } as const;

  /** Betrieblicher Anteil in Hundertsteln Prozent, aufgerundet wie `flaechenSatz`: 16.000 von 48.000 sind 3.334 */
  const betrieblichProzent = (a: { business: number; total: number }) => Math.ceil((a.business * 10_000) / a.total);

  /**
   * Ein Beleg mit einer Arbeitszimmer-Position und der Entnahme darunter, 33,34 % betrieblich. Die Fläche ist wählbar,
   * der Privatanteil folgt dann ihrem Satz — `flaecheIssues` prüft ihn centgenau.
   */
  async function arbeitszimmerBeleg(
    datum: string,
    betrieblich: number,
    payment: "privat" | "bank",
    beschreibung = "Miete Arbeitszimmer",
    flaecheWahl: { kind: "area"; business: number; total: number } = flaeche,
  ) {
    fileSeq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x53, fileSeq % 256, Math.floor(fileSeq / 256), 61]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `arbeitszimmer-${fileSeq}.jpg` });
    const steuer = Math.round((betrieblich * 19) / 100);
    const prozent = betrieblichProzent(flaecheWahl);
    const ganz = betrieblich + Math.round((betrieblich * (10_000 - prozent)) / prozent);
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
          allocation: flaecheWahl,
        },
      ],
    } as Parameters<typeof documents.updateDocument>[2]);
    await documents.bookDocument(actor, id);
    return id;
  }

  it("gleicht Summe(Kosten) mit figures.arbeitszimmer − jahrespauschale ab, auf einem Jahr mit Storno", async () => {
    // Zwei Belege, einer davon storniert: Der Storno ist eine eigene Buchung mit getauschten Seiten
    await arbeitszimmerBeleg("2025-02-10", 33_340, "privat");
    await arbeitszimmerBeleg("2025-03-10", 16_670, "privat", "Abschlag März");
    const storniert = await arbeitszimmerBeleg("2025-04-10", 10_000, "privat");
    await cancellation.cancelDocument(actor, storniert, { reason: "Doppelt erfasst" }, TODAY);
    await pauschalen.createPauschale(actor, { art: "arbeitszimmer", jahr: 2025, monate: [1, 2, 3, 4, 5, 6] }, TODAY);

    const euer = await annual.euerYear(2025);
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a).not.toBeNull();

    // Ein Abschnitt aus den Belegen: alle drei tragen dieselbe Fläche, von der ersten bis zur letzten Buchung. Die Monate
    // der Pauschale (1 bis 6) machen daraus keinen zweiten Abschnitt (#3000)
    expect(a.zeitraeume.map((z) => z.titel)).toEqual(["Februar bis April · 16,00 von 48,00 qm"]);
    expect(a.zeitraeume[0]!.zeilen).toHaveLength(4);
    const summe = a.zeitraeume.reduce((s, z) => s + z.summeBetrieblich, 0);
    expect(summe).toBe(50_010);
    // Der Prüfstein: dieselbe Zahl wie die Anlage EÜR ohne die Pauschale
    expect(euer.figures.arbeitszimmer).toBe(113_010);
    expect(euer.jahrespauschale).toBe(63_000);
    expect(summe).toBe((euer.figures.arbeitszimmer ?? 0) - euer.jahrespauschale);
    // Der Storno geht auf null auf
    expect(a.zeitraeume[0]!.zeilen.filter((z) => z.datum === "2025-04-10").map((z) => z.betrieblich)).toEqual([10_000, -10_000]);
    // Der Abgleich geht auf, also steht kein Hinweis auf dem Blatt
    expect(a.hinweise.filter((h) => h.startsWith("Abgleich mit der Anlage EÜR"))).toEqual([]);
  });

  it("führt je Fläche des Belegs einen Abschnitt, mit erstem und letztem Monat (Umzug)", async () => {
    // Bis Juni das Zimmer mit 16 von 48 qm, ab Juli eines mit 24 von 48 qm: ein Umzug, zwei Flächen, zwei Abschnitte
    await arbeitszimmerBeleg("2025-02-10", 33_340, "privat", "Miete bis Juni");
    await arbeitszimmerBeleg("2025-06-10", 33_340, "privat", "Miete bis Juni");
    await arbeitszimmerBeleg("2025-07-10", 33_340, "privat", "Miete ab Juli", { kind: "area", business: 24_000, total: 48_000 });
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.zeitraeume.map((z) => z.titel)).toEqual(["Februar bis Juni · 16,00 von 48,00 qm", "Juli · 24,00 von 48,00 qm"]);
    expect(a.zeitraeume.map((z) => z.zeilen.length)).toEqual([2, 1]);
    expect(a.zeitraeume.map((z) => z.summeBetrieblich)).toEqual([66_680, 33_340]);
    // Die Fläche steht an der Zeile, der Abschnitt ist keine zweite Wahrheit darüber
    expect(a.zeitraeume[1]!.zeilen[0]!.flaeche).toEqual({ arbeitszimmer: 24, wohnung: 48, prozent: 5_000 });
    // Keine Pauschale gebucht, also kein Pauschalenblock
    expect(a.pauschale).toBeNull();
    expect(a.hinweise.filter((h) => h.startsWith("Abgleich mit der Anlage EÜR"))).toEqual([]);
  });

  /*
   * N6 (#3000): dieselbe Aussage an den gerundeten Zahlen der Probe — Kosten 1.344,75 €, figures.arbeitszimmer 2.394,75 €
   * und eine gebuchte Jahrespauschale von 1.050,00 € (zehn Monate × 105,00 €).
   */
  it("N6: gleicht Kosten 1.344,75 € mit figures.arbeitszimmer 2.394,75 € minus Pauschale 1.050,00 € ab", async () => {
    await arbeitszimmerBeleg("2025-02-10", 134_475, "privat");
    await pauschalen.createPauschale(actor, { art: "arbeitszimmer", jahr: 2025, monate: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }, TODAY);

    const euer = await annual.euerYear(2025);
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    const summe = a.zeitraeume.reduce((s, z) => s + z.summeBetrieblich, 0);

    expect(summe).toBe(134_475);
    expect(euer.figures.arbeitszimmer).toBe(239_475);
    expect(euer.jahrespauschale).toBe(105_000);
    expect(a.pauschale?.betrag).toBe(105_000);
    // Der Prüfstein: Die Kosten sind die Zeile E6003101 ohne die Pauschale
    expect(summe).toBe((euer.figures.arbeitszimmer ?? 0) - euer.jahrespauschale);
    // Der Abgleich geht auf, also steht kein Hinweis auf dem Blatt
    expect(a.hinweise.filter((h) => h.startsWith("Abgleich mit der Anlage EÜR"))).toEqual([]);
  });

  it("nimmt Fläche, Bezeichnung und den privaten Anteil aus den Positionen des Belegs", async () => {
    await arbeitszimmerBeleg("2025-02-10", 33_340, "privat");
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    const zeile = a.zeitraeume[0]!.zeilen[0]!;
    expect(zeile.flaeche).toEqual({ arbeitszimmer: 16, wohnung: 48, prozent: 3_334 });
    expect(zeile.bezeichnung).toBe("Miete Arbeitszimmer");
    expect(zeile.beleg).toBe("AZ-1");
    expect(zeile.konto).toBe("4288");
    expect(zeile.zeile).toBe("E6003101");
    expect(zeile.betrieblich).toBe(33_340);
    expect(zeile.privat).toBe(66_660);
    expect(a.zeitraeume[0]!.summePrivat).toBe(66_660);
  });

  /** Ein Beleg mit zwei Arbeitszimmer-Positionen in verschiedenen Räumen (16 von 48 und 8 von 48 qm), je mit Entnahme */
  async function arbeitszimmerBelegZweiRaeume(datum: string) {
    fileSeq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x53, fileSeq % 256, Math.floor(fileSeq / 256), 61]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `arbeitszimmer-zwei-${fileSeq}.jpg` });
    const entnahme = (net: number, parentId: number, business: number) => ({
      category: "privatentnahme" as const,
      ownAccountId: null,
      taxRate: 1900,
      net,
      tax: Math.round((net * 19) / 100),
      description: "",
      parentId,
      allocation: { kind: "area" as const, business, total: 48_000 },
    });
    await documents.updateDocument(actor, id, {
      supplierName: "Hausverwaltung Muster",
      supplierUstId: "",
      invoiceNumber: `AZ-${fileSeq}`,
      documentDate: datum,
      dueDate: null,
      category: null,
      payment: "privat",
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      amounts: [{ taxRate: 1900, net: 1_200, tax: 228 }],
      positions: [
        { category: "arbeitszimmer", ownAccountId: null, taxRate: 1900, net: 200, description: "Raum eins", parentId: null },
        entnahme(400, 1, 16_000),
        { category: "arbeitszimmer", ownAccountId: null, taxRate: 1900, net: 100, description: "Raum zwei", parentId: null },
        entnahme(500, 3, 8_000),
      ],
    } as Parameters<typeof documents.updateDocument>[2]);
    await documents.bookDocument(actor, id);
    return id;
  }

  /**
   * Ein Beleg mit zwei Arbeitszimmer-Positionen zu verschiedenen Steuersätzen (19 % und 7 %), je mit ihrer Entnahme und
   * derselben Fläche: Das Journal bucht ihn in zwei Aufwandszeilen, eine je Satz.
   */
  async function arbeitszimmerBelegZweiSaetze(datum: string) {
    fileSeq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x53, fileSeq % 256, Math.floor(fileSeq / 256), 61]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `arbeitszimmer-saetze-${fileSeq}.jpg` });
    const steuer = (net: number, rate: number) => Math.round((net * rate) / 10_000);
    // Der Privatanteil folgt der Fläche (33,34 % betrieblich): Entnahme und Steuer je Satz
    const satz = (rate: number, netto: number) => {
      const privat = Math.round((netto * 66_660) / 33_340);
      return {
        position: { category: "arbeitszimmer" as const, ownAccountId: null, taxRate: rate, net: netto, description: `Aufwand ${rate}`, parentId: null },
        entnahme: {
          category: "privatentnahme" as const,
          ownAccountId: null,
          taxRate: rate,
          net: privat,
          tax: steuer(privat, rate),
          description: "",
          parentId: 0,
          allocation: flaeche,
        },
        net: netto + privat,
        tax: steuer(netto, rate) + steuer(privat, rate),
      };
    };
    const neunzehn = satz(1900, 20_000);
    const sieben = satz(700, 10_000);
    await documents.updateDocument(actor, id, {
      supplierName: "Hausverwaltung Muster",
      supplierUstId: "",
      invoiceNumber: `AZ-${fileSeq}`,
      documentDate: datum,
      dueDate: null,
      category: null,
      payment: "privat",
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      amounts: [
        { taxRate: 1900, net: neunzehn.net, tax: neunzehn.tax },
        { taxRate: 700, net: sieben.net, tax: sieben.tax },
      ],
      positions: [neunzehn.position, { ...neunzehn.entnahme, parentId: 1 }, sieben.position, { ...sieben.entnahme, parentId: 3 }],
    } as Parameters<typeof documents.updateDocument>[2]);
    await documents.bookDocument(actor, id);
    return id;
  }

  it("führt einen Beleg mit zwei Räumen auf eine Zeile ohne Fläche zusammen", async () => {
    await arbeitszimmerBelegZweiRaeume("2025-02-10");
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    // Ein Beleg ist eine Zeile: Zwei Räume mit verschiedenen Flächen lassen sich nicht auf eine Fläche zurückführen, und
    // eine Fläche je Beleg ist die Zusage des ADR; die Zeile bleibt deshalb ohne Fläche statt eine zu raten
    expect(a.zeitraeume[0]!.zeilen).toHaveLength(1);
    expect(a.zeitraeume[0]!.zeilen[0]).toMatchObject({ netto: 300, steuer: 57, betrieblich: 300, privat: 900, flaeche: null });
  });

  it("setzt Netto, Steuer und Privatanteil je Buchungszeile, nicht je Beleg", async () => {
    await arbeitszimmerBelegZweiSaetze("2025-02-10");
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    const block = a.zeitraeume[0]!;
    // Zwei Steuersätze, zwei Aufwandszeilen: Netto, Steuer und die Entnahme gehören zum Satz der Zeile. Vorher stand an
    // jeder Zeile der ganze Beleg, der Privatanteil zählte also doppelt
    expect(block.zeilen).toHaveLength(2);
    expect(block.zeilen.map((z) => [z.netto, z.steuer, z.betrieblich, z.privat]).sort((x, y) => x[0]! - y[0]!)).toEqual([
      [10_000, 700, 10_000, 19_994],
      [20_000, 3_800, 20_000, 39_988],
    ]);
    expect(block.summeBetrieblich).toBe(30_000);
    // 599,82 EUR privat auf dem Beleg, nicht 1.199,64 EUR
    expect(block.summePrivat).toBe(59_982);
    expect(block.zeilen[0]!.flaeche).toEqual({ arbeitszimmer: 16, wohnung: 48, prozent: 3_334 });
  });

  it("gibt der Stornozeile ihr Vorzeichen auch in Netto und Steuer mit", async () => {
    const storniert = await arbeitszimmerBeleg("2025-02-10", 25_000, "privat");
    await cancellation.cancelDocument(actor, storniert, { reason: "Doppelt erfasst" }, TODAY);
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    const zeilen = a.zeitraeume[0]!.zeilen;
    expect(zeilen).toHaveLength(2);
    // Die Stornozeile ist eine Buchung mit getauschten Seiten: Ihr Vorzeichen gilt für alle Beträge der Zeile, nicht nur
    // für den betrieblichen Anteil
    const storno = zeilen.find((z) => z.betrieblich < 0)!;
    expect(storno.netto).toBe(-25_000);
    expect(storno.steuer).toBe(-4_750);
    expect(storno.privat).toBeLessThan(0);
    // Zusammen mit der Ausgangsbuchung steht die Zeile auf null, auch in der Summe des Zeitraums
    expect(zeilen.reduce((summe, z) => summe + z.netto, 0)).toBe(0);
    expect(a.zeitraeume[0]!.summeBetrieblich).toBe(0);
    expect(a.zeitraeume[0]!.summePrivat).toBe(0);
    expect(a.hinweise.filter((h) => h.startsWith("Abgleich mit der Anlage EÜR"))).toEqual([]);
  });

  it("lässt die gebuchte Pauschale nicht als Aufwand durchgehen", async () => {
    await pauschalen.createPauschale(actor, { art: "arbeitszimmer", jahr: 2025, monate: [1, 2, 3, 4, 5, 6] }, TODAY);
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    // Die Pauschale steht im Journal auf demselben Konto (4288); als Kostenzeile darf sie nicht auftauchen
    expect(a.zeitraeume[0]!.zeilen).toEqual([]);
    // Und ihre Monate erzeugen keinen Kostenabschnitt: genau ein Abschnitt „Jahr“, kein „Januar bis Juni“ (#3000)
    expect(a.zeitraeume.map((z) => z.titel)).toEqual(["Jahr"]);
    expect(a.pauschale).toMatchObject({ betrag: 63_000, monate: [1, 2, 3, 4, 5, 6] });
    expect(a.hinweise.join(" ")).toContain("keine Aufwendungen");
  });

  it("erzeugt das PDF mit den Summen im Text, und ein Jahr ohne Daten hat keines", async () => {
    await arbeitszimmerBeleg("2025-02-10", 33_340, "privat");
    await pauschalen.createPauschale(actor, { art: "arbeitszimmer", jahr: 2025, monate: [1, 2, 3, 4, 5, 6] }, TODAY);
    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2025, "2025-12-31"))!;
    expect(datei.filename).toBe("Jahresaufstellung-Arbeitszimmer-2025.pdf");
    expect(new TextDecoder().decode(datei.pdf.slice(0, 5))).toBe("%PDF-");
    const text = pdfText(datei.pdf);
    expect(text).toContain("Jahresaufstellung häusliches Arbeitszimmer 2025");
    expect(text).toContain("Zeitraum Februar · 16,00 von 48,00 qm");
    // N4 (#3000): Der Satz zur fehlenden Handeingabe steht auf dem Blatt, nicht nur im Code. Im extrahierten Text
    // bricht die Zeile um, deshalb über den um Leerraum zusammengefassten Blatt-Text prüfen.
    expect(text.replace(/\s+/g, " ")).toContain("führt dieses Blatt bei tatsächlichen Kosten nicht");
    expect(text).toContain("333,40");
    expect(text).toContain("16,00 von 48,00 qm");
    expect(text).toContain("33,34 %");
    expect(text).toContain("630,00");
    // Kein Blatt ohne Daten: Das Tor ist die Datenlage, nicht die Rechtsform
    expect(await aufstellung.arbeitszimmerAufstellungDatei(2024, "2025-12-31")).toBeNull();
    expect(await aufstellung.arbeitszimmerAufstellungJahr(2024)).toBeNull();
    expect(await aufstellung.arbeitszimmerAufstellungVorhanden(2024)).toBe(false);
  });

  it("nennt die Differenz zur Anlage EÜR, wenn ein Beleg erst mit der Zahlung zählt", async () => {
    // payment „bank“ ohne Bankzuordnung: gebucht auf Verbindlichkeiten, in der EÜR erst mit der Zahlung (§ 11 EStG)
    await arbeitszimmerBeleg("2025-02-10", 33_340, "bank");
    const euer = await annual.euerYear(2025);
    expect(euer.figures.arbeitszimmer ?? 0).toBe(0);
    const a = (await aufstellung.arbeitszimmerAufstellungJahr(2025))!;
    expect(a.zeitraeume[0]!.summeBetrieblich).toBe(33_340);
    const hinweis = a.hinweise.find((h) => h.startsWith("Abgleich mit der Anlage EÜR"));
    expect(hinweis).toContain("333,40 €");
    expect(hinweis).toContain("0,00 €");
    // Das Tor des Abrufs ist die Datenlage und nicht die EÜR-Zahl: der Link erscheint, obwohl dort 0 steht, und das
    // Blatt trägt den Betrag schon vor der Zahlung
    expect(await aufstellung.arbeitszimmerAufstellungVorhanden(2025)).toBe(true);
    const datei = (await aufstellung.arbeitszimmerAufstellungDatei(2025, "2025-12-31"))!;
    expect(pdfText(datei.pdf)).toContain("333,40");
  });
});
