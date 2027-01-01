import { describe, expect, it } from "vitest";
import { buildEInvoice } from "./xml.ts";
import { sampleDocument } from "./samples.ts";
import { characterInPdf } from "./satz.ts";
import type { InvoiceDocument } from "./types.ts";
import { ZeichenFehler, zeichenFehler, zeichenName } from "./zeichen-fehler.ts";

const SYSTEMSCHRIFT_SETZT_VEKTOR = await characterInPdf("a⃗");

/** Meldung von Typst, wie sie beim Schreiben des PDF/A kommt (0.7.0 des Node-Compilers), mit dem Zeichen in Rust-Schreibweise */
const typst = (...zeichen: string[]) =>
  new Error(
    `[${zeichen
      .map(
        (z) =>
          `SourceDiagnostic { severity: Error, span: Span(1), message: "PDF/A-3b error: the text \`\\"${z}\\"\` could not be displayed with font \`\\"IBM Plex Sans\\"\`", trace: [], hints: ["try using a different font"] }`,
      )
      .join(", ")}]`,
  );
const meldung = (error: Error, daten: unknown) => zeichenFehler(error, daten)?.message;

describe("Meldung zu einem Zeichen, das keine Schrift setzt (#4573)", () => {
  it("nennt das Zeichen, den Text und in einem Brief die Stelle", () => {
    const brief = {
      docTitle: "Rechnung für 東京",
      senderLine: "Erika Mustermann · Berlin",
      author: "Erika Mustermann",
      recipient: ["Beispiel GmbH"],
      lines: [
        { pos: "1", description: "Beratung", detail: null },
        { pos: "2.1", description: "Beratung 東京", detail: null },
      ],
      meta: [{ label: "Bestellung", value: "PO-東" }],
    };
    expect(meldung(typst("東", "京"), brief)).toBe(
      "Haben kann das Zeichen „東“ (U+6771) nicht drucken. Es steht in „Beratung 東京“ (Position 2.1). Bitte ändere es dort.",
    );
    const { lines: _, ...ohnePositionen } = brief;
    expect(meldung(typst("東"), ohnePositionen)).toContain("„PO-東“ (Bestellung)");
    expect(meldung(typst("東"), { ...ohnePositionen, recipient: ["東京 GmbH", "Weg 1"] })).toContain("„東京 GmbH“ (Anschrift des Empfängers)");
    expect(meldung(typst("東"), { ...ohnePositionen, meta: [], author: "東 Design" })).toContain("„東 Design“ (Firmenname)");
  });

  it("nennt Texte wie im Formular: Kopf- und Fußtext, in der Mahnung Einleitung und Schluss", () => {
    const beleg = { senderLine: "Erika Mustermann · Berlin", intro: "Hallo 東", note: "Danke 京" };
    expect(meldung(typst("東"), beleg)).toContain("„Hallo 東“ (Kopftext)");
    expect(meldung(typst("京"), beleg)).toContain("„Danke 京“ (Fußtext)");
    const mahnung = { senderLine: "Erika Mustermann · Berlin", intro: "Hallo 東", closing: "Gruß 京" };
    expect(meldung(typst("東"), mahnung)).toContain("„Hallo 東“ (Einleitung)");
    expect(meldung(typst("京"), mahnung)).toContain("„Gruß 京“ (Schluss)");
  });

  it("auf anderen Blättern nennt sie nur den Text, in einer beschrifteten Zeile auch die Beschriftung", () => {
    expect(meldung(typst("東"), { recipient: [["A", "Lager 東"]] })).toContain("Es steht in „Lager 東“. Bitte");
    expect(meldung(typst("東"), { rows: [{ label: "Fahrzeug", value: "東 1" }] })).toContain("„東 1“ (Fahrzeug)");
  });

  it("nennt den Titel des Dokuments zuletzt: Haben setzt ihn aus Firma oder Person zusammen, ändern lässt er sich nicht", () => {
    expect(meldung(typst("東"), { docTitle: "BWA März 2026 東京 GmbH", author: "東京 GmbH" })).toContain("„東京 GmbH“ (Firmenname)");
    expect(meldung(typst("東"), { docTitle: "Lohnkonto 2026 Anna 東", person: { name: "Anna 東" } })).toContain("Es steht in „Anna 東“. Bitte");
    expect(meldung(typst("東"), { docTitle: "Kasse 東" })).toContain("„Kasse 東“");
  });

  it("kürzt langen Text auf die Umgebung des Zeichens und schreibt ihn in eine Zeile", () => {
    const text = `${"Anfang ".repeat(20)}\nhier 東 dort\n${" Ende".repeat(20)}`;
    expect(meldung(typst("東"), { text })).toMatch(/Es steht in „….{10,30} hier 東 dort .{10,30}…“\./u);
  });

  it("nennt ein zusammengesetztes Emoji ganz und ein unsichtbares Zeichen mit seiner Nummer", () => {
    expect(meldung(typst("👨", "\\\\u{200d}", "👩"), { text: "Familie 👨‍👩‍👧" })).toContain(
      "das Zeichen „👨‍👩‍👧“ (U+1F468 U+200D U+1F469 U+200D U+1F467) nicht",
    );
    expect(meldung(typst("\\\\u{7}"), { text: "a\u0007b" })).toContain("das Zeichen U+0007 nicht drucken");
    expect(meldung(typst("🇩", "🇪"), { text: "🇦🇩🇪" })).toContain("das Zeichen „🇩🇪“ (U+1F1E9 U+1F1EA) nicht drucken. Es steht in „🇩🇪“");
    expect(zeichenName("東")).toBe("„東“ (U+6771)");
  });

  it("nennt 3️⃣ ganz und an seiner Stelle, obwohl Typst zuerst die Ziffer nennt, die auch in der Anschrift steht", () => {
    const beleg = { senderLine: "Erika Mustermann · Berlin", recipient: ["Marktplatz 3"], lines: [{ pos: "1", description: "3️⃣ Tage Workshop" }] };
    expect(meldung(typst("3", "\\\\u{fe0f}", "\\\\u{20e3}"), beleg)).toBe(
      "Haben kann das Zeichen „3️⃣“ (U+0033 U+FE0F U+20E3) nicht drucken. Es steht in „3️⃣ Tage Workshop“ (Position 1). Bitte ändere es dort.",
    );
  });

  it.skipIf(SYSTEMSCHRIFT_SETZT_VEKTOR)("so auch im echten PDF, wo keine Systemschrift a⃗ setzt", async () => {
    const doc = sampleDocument();
    const beleg = { ...doc, buyer: { ...doc.buyer, strasse: "Am Markt 3" }, lines: [{ ...doc.lines[0]!, description: "a⃗ als Vektor" }] };
    await expect(buildEInvoice(beleg)).rejects.toThrow("das Zeichen „a⃗“ (U+0061 U+20D7) nicht drucken. Es steht in „a⃗ als Vektor“ (Position 1)");
  });

  it("nennt von mehreren Zeichen hintereinander nur das erste", () => {
    expect(meldung(typst("한", "국"), { text: "한국" })).toContain("das Zeichen „한“ (U+D55C) nicht");
    expect(meldung(typst("1", "\\u{fe0f}", "\\u{20e3}", "2", "\\u{fe0f}", "\\u{20e3}"), { text: "1️⃣2️⃣" })).toContain("das Zeichen „1️⃣“ (");
  });

  it("steht das Zeichen in der Beschriftung selbst, wiederholt sie den Text nicht als Stelle", () => {
    const zeile = { label: "1. Anzahlung 東", amount: "100,00 €" };
    expect(meldung(typst("東"), { rows: [zeile] })).toContain("Es steht in „1. Anzahlung 東“. Bitte");
    expect(meldung(typst("東"), { senderLine: "Erika Mustermann · Berlin", plan: [zeile] })).toContain("„1. Anzahlung 東“ (Zahlungsplan)");
  });

  it("steht das Zeichen in keinem Text, etwa weil ein eigenes Layout es druckt, nennt sie die möglichen Stellen", () => {
    expect(meldung(typst("東"), { text: "ohne" })).toBe(
      "Haben kann das Zeichen „東“ (U+6771) nicht drucken. Bitte ändere es im Beleg, am Kontakt oder im eigenen Layout.",
    );
  });

  it("lässt andere Fehler, wie sie sind", () => {
    expect(zeichenFehler(new Error("[]"), { text: "東" })).toBeUndefined();
    expect(zeichenFehler("could not be displayed", {})).toBeUndefined();
  });

  it("jedes PDF wirft sie statt der Meldung von Typst; U+50000 ist nicht vergeben und fehlt jeder Schrift", async () => {
    const doc = sampleDocument();
    const [zeile] = doc.lines;
    const setzen = (over: Partial<InvoiceDocument>) => buildEInvoice({ ...doc, ...over });
    await expect(setzen({ lines: [{ ...zeile!, description: "Beratung \u{50000}" }] })).rejects.toThrow(
      new ZeichenFehler("Haben kann das Zeichen U+50000 nicht drucken. Es steht in „Beratung \u{50000}“ (Position 1). Bitte ändere es dort."),
    );
    await expect(setzen({ intro: "Guten Tag \u{50000}" })).rejects.toThrow("„Guten Tag \u{50000}“ (Kopftext)");
    await expect(setzen({ note: "Danke \u{50000}" })).rejects.toThrow("„Danke \u{50000}“ (Fußtext)");
    await expect(setzen({ buyer: { ...doc.buyer, ort: "Bonn \u{50000}" } })).rejects.toThrow(/\u{50000}“ \(Anschrift des Empfängers\)/u);
    await expect(setzen({ references: { project: "P \u{50000}" } })).rejects.toThrow("„P \u{50000}“ (Projekt)");
  });
});
