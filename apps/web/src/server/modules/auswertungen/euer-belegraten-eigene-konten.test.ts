import type { Kontenrahmen } from "@haben/core";
import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import type { DocumentInput } from "../belege/beleg-schema.ts";
import { tamper } from "./test-anhaengbar.ts";
import { actor, firma, umgebung, umsatz } from "./test-korrektur-ausbuchung.ts";

/*
 * Ein eigenes Aufwandskonto zählt in der EÜR wie das Konto seiner Elternkategorie (#270). Eine Teilzahlung verteilt sich deshalb
 * auf die Zeilen der EÜR wie bei demselben Beleg ohne eigenes Konto, auch der Rundungscent (#4371). Grenze: Sind die größten Zeilen
 * nach dem Zusammenfassen je Kategorie gleich hoch, entscheidet die gebuchte Kontonummer, in welcher der Cent landet. Alle Daten
 * sind erfunden.
 */

const EIGENES_KONTO: Record<Kontenrahmen, string> = { SKR03: "4999", SKR04: "6999" };

const faelle = (["SKR03", "SKR04"] as const).flatMap((kontenrahmen) => (["ist", "soll"] as const).map((versteuerung) => ({ kontenrahmen, versteuerung })));

describe.skipIf(!testDatabaseUrl)("EÜR: Teilzahlung eines Belegs mit eigenem Aufwandskonto (Postgres, #4371)", () => {
  const u = umgebung();

  /**
   * Beleg über 10,00 € und 10,00 € Software und 15,00 € einer anderen Kategorie (netto), davon `bezahlt`; die zweite
   * Position auf `ownAccountId`. Ein negatives `bezahlt` ist die Erstattung zu einer Gutschrift über dieselben Beträge.
   */
  async function bezahlterBeleg(ownAccountId: string | null, taxRate: 0 | 1900, bezahlt: number, andere: "geldverkehr" | "werbung" = "geldverkehr") {
    const documents = await import("../belege/index.ts");
    u.zaehler += 1;
    const { id } = await documents.uploadDocument(actor, {
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x65, u.zaehler % 256]),
      filename: `eigenes-konto-${u.zaehler}.jpg`,
    });
    const s = bezahlt < 0 ? -1 : 1;
    const net = s * 2_000;
    const tax = (net * taxRate) / 10_000;
    await documents.updateDocument(actor, id, {
      supplierName: "Bürohaus Beispiel GmbH",
      supplierUstId: "",
      invoiceNumber: `EK-${u.zaehler}`,
      documentDate: "2026-01-05",
      dueDate: null,
      payment: "bank",
      note: "",
      amounts:
        taxRate === 0
          ? [{ taxRate, net: s * 3_500, tax }]
          : [
              { taxRate, net, tax },
              { taxRate: 0, net: s * 1_500, tax: 0 },
            ],
      positions: [
        { category: "software", taxRate, net: s * 1_000 },
        { category: "software", taxRate, net: s * 1_000, ownAccountId },
        { category: andere, taxRate: 0, net: s * 1_500 },
      ],
    } as DocumentInput);
    await documents.bookDocument(actor, id);
    const transactionId = await umsatz(u, -bezahlt, "2026-01-10");
    await u.bank.allocate(actor, { kind: "document", transactionId, documentId: id, amount: -bezahlt });
    return id;
  }

  async function storniere(id: string) {
    const documents = await import("../belege/index.ts");
    const zuordnungen = await u.sql<{ id: string }[]>`select id from allocations where document_id = ${id}`;
    await documents.cancelDocument(actor, id, { reason: "Falsch gebucht", allocationIds: zuordnungen.map((z) => z.id) }, "2026-02-01");
  }

  async function eigenesKonto(kontenrahmen: Kontenrahmen) {
    const { createOwnAccount } = await import("../eigene-konten/index.ts");
    return createOwnAccount(actor, { account: EIGENES_KONTO[kontenrahmen], name: "Software: Entwicklung", parentCategory: "software" });
  }

  async function euer(): Promise<Record<string, number>> {
    const e = await u.reports.euerForYear(2026);
    return Object.fromEntries([...e.einnahmen, ...e.ausgaben].filter((z) => z.amount !== 0).map((z) => [z.key, z.amount]));
  }

  async function bwa(): Promise<Record<string, number>> {
    const { zeilen } = await u.reports.bwaBericht({ von: "2026-01-01", bis: "2026-01-31" }, "keiner");
    return Object.fromEntries(zeilen.filter((z) => z.art === "zeile" && z.betrag !== 0).map((z) => [z.key, z.betrag]));
  }

  describe.each(faelle)("$kontenrahmen, $versteuerung", (fall) => {
    // 20,00 € × 10,02 / 35,00 = 5,73 € und 15,00 € × 10,02 / 35,00 = 4,29 €. Je Konto gerundet wären es 2 × 2,86 € und 4,29 €, und
    // der fehlende Cent ginge auf die 15,00 €: 5,72 € und 4,30 €
    describe.each([
      { name: "steuerfrei", satz: 0, bezahlt: 1_002, erwartet: { "ausgabe:software": 573, "ausgabe:geldverkehr": 429 } },
      // Vorsteuer 3,80 € × 10,02 / 38,80 = 0,98 €, Netto 9,04 €
      { name: "19 %", satz: 1_900, bezahlt: 1_002, erwartet: { "ausgabe:software": 517, "ausgabe:geldverkehr": 387, vorsteuer: 98 } },
    ] as const)("$name", ({ satz, bezahlt, erwartet }) => {
      it.each([{ konto: "ohne eigenes Konto" }, { konto: "mit eigenem Konto" }])(
        "EÜR $konto",
        async ({ konto }) => {
          await firma(u, fall);
          await bezahlterBeleg(konto === "mit eigenem Konto" ? await eigenesKonto(fall.kontenrahmen) : null, satz, bezahlt);
          expect(await euer()).toEqual(erwartet);
        },
        60_000,
      );
    });

    // Zwei Sätze mit demselben Steuerschlüssel (Kleinunternehmer) bleiben getrennte Zeilen, auch mit eigenem Konto.
    // 36,90 € bezahlt mit 10,09 €: 325 + 273 + 410 = 1.008 Cent, der fehlende Cent geht an die Entnahme
    it.each([{ konto: "ohne eigenes Konto" }, { konto: "mit eigenem Konto" }])(
      "EÜR mit zwei Steuersätzen und Entnahme $konto",
      async ({ konto }) => {
        await firma(u, { ...fall, kleinunternehmer: true });
        const ownAccountId = konto === "mit eigenem Konto" ? await eigenesKonto(fall.kontenrahmen) : null;
        const documents = await import("../belege/index.ts");
        u.zaehler += 1;
        const { id } = await documents.uploadDocument(actor, {
          bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x66, u.zaehler % 256]),
          filename: `zwei-saetze-${u.zaehler}.jpg`,
        });
        await documents.updateDocument(actor, id, {
          supplierName: "Bürohaus Beispiel GmbH",
          supplierUstId: "",
          invoiceNumber: `ZS-${u.zaehler}`,
          documentDate: "2026-01-05",
          dueDate: null,
          payment: "bank",
          note: "",
          amounts: [
            { taxRate: 1900, net: 1_000, tax: 190 },
            { taxRate: 0, net: 2_500, tax: 0 },
          ],
          positions: [
            { category: "software", taxRate: 1900, net: 1_000 },
            { category: "software", taxRate: 0, net: 1_000, ownAccountId },
            { category: "privatentnahme", taxRate: 0, net: 1_500 },
          ],
        } as DocumentInput);
        await documents.bookDocument(actor, id);
        const transactionId = await umsatz(u, -1_009, "2026-01-10");
        await u.bank.allocate(actor, { kind: "document", transactionId, documentId: id, amount: -1_009 });
        expect((await euer())["ausgabe:software"]).toBe(598);
      },
      60_000,
    );

    // Werbung statt Geldverkehr: Software und Geldverkehr stehen in der BWA in derselben Zeile, der Cent fiele dort nicht auf
    it.each([{ konto: "ohne eigenes Konto" }, { konto: "mit eigenem Konto" }])(
      "BWA $konto",
      async ({ konto }) => {
        await firma(u, fall);
        await bezahlterBeleg(konto === "mit eigenem Konto" ? await eigenesKonto(fall.kontenrahmen) : null, 0, 1_002, "werbung");
        expect(await bwa()).toEqual({ verschiedeneKosten: 573, werbeReise: 429 });
      },
      60_000,
    );

    it("Gutschrift mit Teilerstattung und Storno eines teilbezahlten Belegs", async () => {
      await firma(u, fall);
      const konto = await eigenesKonto(fall.kontenrahmen);
      await bezahlterBeleg(konto, 0, -1_002);
      const gutschrift = { "ausgabe:software": -573, "ausgabe:geldverkehr": -429 };
      expect(await euer()).toEqual(gutschrift);
      const id = await bezahlterBeleg(konto, 0, 1_002);
      expect(await euer()).toEqual({});
      await storniere(id);
      expect(await euer()).toEqual(gutschrift);
    }, 60_000);

    // Bis #4371 stand keine Gruppe an den Zeilen; gebuchte Werte ändern sich nicht
    it("Altbestand ohne Gruppe behält seine Werte und lässt sich stornieren", async () => {
      await firma(u, fall);
      const id = await bezahlterBeleg(await eigenesKonto(fall.kontenrahmen), 0, 1_002);
      await u.sql.begin((tx) => tamper(tx, () => tx`update journal_lines set euer_gruppierung = null`));
      expect(await euer()).toEqual({ "ausgabe:software": 572, "ausgabe:geldverkehr": 430 });
      await storniere(id);
      expect(await euer()).toEqual({});
    }, 60_000);
  });
});
