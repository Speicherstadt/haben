import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { EXTRACTION_INSTRUCTIONS, extractionSchema, toFields, type Extraction } from "./extraction-schema.ts";

/*
 * #2485: Vorzeichen je Betragszeile.
 *
 * Eine Rechnung kann Positionen mit 19 % und daneben eine Gutschrift ohne Umsatzsteuer führen. Die Auslesung hat bisher
 * allen Beträgen dasselbe Vorzeichen gegeben, gesteuert von `istGutschrift` für den ganzen Beleg. Bei so einem Beleg
 * wurde die Gutschrift zum negativen 19-%-Betrag, und die Vorsteuer war falsch.
 *
 * Seit dieser Fassung trägt jede Betragszeile ihr eigenes Vorzeichen. Es ist das Vorzeichen des **gebuchten** Betrags,
 * nicht das gedruckte: Auf einer Gutschrift stehen die Beträge oft mit Plus, gebucht werden sie mit Minus. Fehlt das
 * Feld (ältere Antworten), entscheidet `istGutschrift` für den ganzen Beleg wie bisher.
 */

const grundlage: Extraction = {
  lieferant: "Anbieter GmbH",
  lieferantUstId: "DE123456789",
  lieferantIban: null,
  lieferantIbanFundstelle: null,
  empfaenger: null,
  empfaengerUstId: null,
  rechnungsnummer: "A-1",
  belegdatum: "2026-11-21",
  leistungVon: null,
  leistungBis: null,
  faelligAm: null,
  waehrung: "EUR",
  istGutschrift: false,
  betraege: [],
  brutto: null,
  positionen: null,
  kategorie: "telefon",
  reverseCharge: null,
  hinweis: null,
  keinBeleg: false,
};

/** Beleg aus dem Issue, Beispiel A: Leistungen zu 19 %, daneben eine Gutschrift ohne Umsatzsteuer. */
const beispielA: Extraction = {
  ...grundlage,
  istGutschrift: true,
  betraege: [
    { steuersatz: "19", netto: "51.39", steuer: "9.76", vorzeichen: "plus" },
    { steuersatz: "0", netto: "240.00", steuer: "0.00", vorzeichen: "minus" },
  ],
  brutto: "-178.85",
  positionen: [
    { beschreibung: "Grundpreise", steuersatz: "19", netto: "50.38" },
    { beschreibung: "Verbindungspreise", steuersatz: "19", netto: "1.01" },
    { beschreibung: "Gutschriften", steuersatz: "0", netto: "240.00" },
  ],
};

/** Beleg aus dem Issue, Beispiel B: eine positive Position ohne Umsatzsteuer neben 19 %. */
const beispielB: Extraction = {
  ...grundlage,
  betraege: [
    { steuersatz: "19", netto: "33.57", steuer: "6.38", vorzeichen: "plus" },
    { steuersatz: "0", netto: "20.00", steuer: "0.00", vorzeichen: "plus" },
  ],
  brutto: "59.95",
  positionen: [
    { beschreibung: "Grundpreis", steuersatz: "19", netto: "33.57" },
    { beschreibung: "Leistungen Dritter", steuersatz: "0", netto: "20.00" },
  ],
};

/** Reine Gutschrift, wie der Lieferant sie positiv druckt: 33,57 € + 6,38 € zu 19 %, 20,00 € ohne Steuer. */
const reineGutschrift = (vorzeichen?: "plus" | "minus"): Extraction => ({
  ...grundlage,
  istGutschrift: true,
  betraege: [
    { steuersatz: "19", netto: "33.57", steuer: "6.38", ...(vorzeichen ? { vorzeichen } : {}) },
    { steuersatz: "0", netto: "20.00", steuer: "0.00", ...(vorzeichen ? { vorzeichen } : {}) },
  ],
  brutto: "59.95",
});

const summe = (fields: ReturnType<typeof toFields>, feld: "net" | "tax") => fields.amounts.reduce((s, a) => s + a[feld], 0);

describe("Vorzeichen je Betragszeile (#2485)", () => {
  it("bucht die Gutschrift ohne Steuer negativ, lässt die Vorsteuer aber positiv", () => {
    const fields = toFields(beispielA);
    expect(fields.amounts.find((a) => a.taxRate === 1900)).toEqual({ taxRate: 1900, net: 5139, tax: 976 });
    expect(fields.amounts.find((a) => a.taxRate === 0)).toEqual({ taxRate: 0, net: -24000, tax: 0 });
    // Vorsteuer bleibt positiv: 9,76 €, nicht −9,76 €.
    expect(summe(fields, "tax")).toBe(976);
    // Netto mindert der Aufwand: 51,39 € − 240,00 €.
    expect(summe(fields, "net")).toBe(-18861);
    expect(fields.statedGross).toBe(-17885);
    expect(fields.warnings).not.toContain("Die Beträge laufen gegen die Richtung des Belegs");
  });

  it("nimmt beide Zeilen positiv, wenn der Beleg keine Gutschrift ist", () => {
    const fields = toFields(beispielB);
    expect(summe(fields, "net")).toBe(5357);
    expect(summe(fields, "tax")).toBe(638);
    expect(fields.statedGross).toBe(5995);
    expect(fields.warnings).not.toContain("Summe aus Netto und Steuer weicht vom Gesamtbetrag ab");
  });

  it("gibt Belegzeilen das Vorzeichen ihrer Betragszeile", () => {
    const fields = toFields(beispielA);
    expect(fields.positionen?.find((z) => z.description === "Gutschriften")?.net).toBe(-24000);
    expect(fields.positionen?.find((z) => z.description === "Grundpreise")?.net).toBe(5038);
    expect(fields.warnings.filter((w) => w.startsWith("Belegzeilen passen nicht"))).toEqual([]);
  });

  it("liest alte Antworten ohne Vorzeichen in beide Richtungen wie bisher", () => {
    // Ohne Feld entscheidet istGutschrift: keine Gutschrift positiv, Gutschrift negativ.
    expect(toFields(beispielB).amounts.every((a) => a.net > 0)).toBe(true);
    const alt = toFields(reineGutschrift());
    expect(summe(alt, "net")).toBe(-5357);
    expect(summe(alt, "tax")).toBe(-638);
    expect(alt.statedGross).toBe(-5995);
    expect(alt.warnings).not.toContain("Die Beträge laufen gegen die Richtung des Belegs");
  });

  it("warnt, wenn eine Gutschrift mit mehreren Steuersätzen ohne Zeilenvorzeichen kommt", () => {
    // Ohne Vorzeichen gilt der Belegkopf für alle Zeilen. Auf einer Gutschrift mit zwei Steuersätzen wird damit auch
    // die Leistung minus, die Vorsteuer kommt mit falschem Vorzeichen heraus — der Fehler aus #2485. Die
    // Richtungsprüfung schweigt, weil die Summe zum Kopf passt; deshalb ein eigener Hinweis.
    const ohneFeld: Extraction = {
      ...beispielA,
      betraege: [
        { steuersatz: "19", netto: "51.39", steuer: "9.76" },
        { steuersatz: "0", netto: "240.00", steuer: "0.00" },
      ],
    };
    const fields = toFields(ohneFeld);
    expect(summe(fields, "tax")).toBe(-976);
    expect(fields.warnings).toContain("Vorzeichen der Zeilen fehlt: alle Beträge wurden nach dem Beleg gerichtet");
  });

  it("meldet ein Zeilenvorzeichen, das nur an einem Teil der Beträge fehlt", () => {
    // Schema-gültige Antwort: die Gutschriftzeile trägt minus, die Leistungszeile nicht. Für die Leistung gilt dann der
    // Belegkopf, sie wird minus, und die Vorsteuer steht mit falschem Vorzeichen — derselbe Fehler wie in #2485, nur
    // halb gefüllt. Der Hinweis darf dort nicht „alle Beträge“ behaupten.
    const halb: Extraction = {
      ...beispielA,
      betraege: [
        { steuersatz: "19", netto: "51.39", steuer: "9.76" },
        { steuersatz: "0", netto: "240.00", steuer: "0.00", vorzeichen: "minus" },
      ],
    };
    const fields = toFields(halb);
    expect(fields.warnings).toContain("Vorzeichen der Zeilen fehlt bei 1 von 2 Beträgen: dort gilt das Vorzeichen des Belegs");
    expect(fields.warnings.some((w) => w.includes("alle Beträge"))).toBe(false);
    // Die Summenmeldung bleibt daneben stehen; der neue Hinweis nennt erst ihre Ursache.
    expect(fields.warnings).toContain("Summe aus Netto und Steuer weicht vom Gesamtbetrag ab");
  });

  it("bucht eine reine Gutschrift ohne Feld richtig und nennt den Rückfall", () => {
    // Ohne Feld ist der Rückfall auf einer reinen Gutschrift richtig: alle Zeilen sind Gutschriften, alle minus. Der
    // Hinweis steht trotzdem daneben, weil sich die reine von einer gemischten Gutschrift ohne das Feld nicht
    // unterscheiden lässt; ob das Feld Pflicht werden soll, ist eine eigene Entscheidung.
    const fields = toFields(reineGutschrift());
    expect(summe(fields, "net")).toBe(-5357);
    expect(summe(fields, "tax")).toBe(-638);
    expect(fields.warnings).toEqual(["Vorzeichen der Zeilen fehlt: alle Beträge wurden nach dem Beleg gerichtet"]);
  });

  it("meldet einen negativ gedruckten Betrag ohne Zeilenvorzeichen", () => {
    // `mitVorzeichen` nimmt Math.abs: Aus −100,00 € wird sonst still +100,00 €, und die Richtungsprüfung kann es nicht
    // sehen, weil das Vorzeichen vorher normalisiert wurde.
    const minusGedruckt: Extraction = {
      ...grundlage,
      betraege: [{ steuersatz: "19", netto: "-100.00", steuer: "-19.00" }],
      brutto: "-119.00",
    };
    const fields = toFields(minusGedruckt);
    expect(fields.amounts).toEqual([{ taxRate: 1900, net: 10000, tax: 1900 }]);
    expect(fields.warnings).toContain("Betrag zu 19 % steht mit Minus, aber ohne vorzeichen: gebucht wird nach der Richtung des Belegs");
  });

  it("lässt die Belegzeilen eines gemischten Satzes saldiert, wie die Betragszeile", () => {
    // Die Anweisung verlangt, eine Leistung und eine Gutschrift desselben Satzes in einer Betragszeile zu saldieren.
    // Die Vorgabe für positionen („die Zeilen eines Steuersatzes ergeben zusammen den Nettobetrag“) wäre dann
    // unerfüllbar, wenn dort die Papierzeilen stünden; sie nennt deshalb den saldierten Betrag.
    expect(EXTRACTION_INSTRUCTIONS).toContain("trage sie hier als eine Zeile mit dem saldierten Betrag ein");
  });

  /*
   * Der Blocker aus Prüfrunde 2: Auf einer positiv gedruckten Gutschrift gibt es zwei Modellantworten, die sich in der
   * Buchung widersprechen, wenn das Feld „wie gedruckt" statt „wie gebucht" gelesen wird. Hier stehen alle drei
   * Antwortformen nebeneinander.
   */
  it("bucht eine positiv gedruckte Gutschrift negativ, wenn die Zeilen minus tragen", () => {
    const fields = toFields(reineGutschrift("minus"));
    expect(summe(fields, "net")).toBe(-5357);
    expect(summe(fields, "tax")).toBe(-638);
    expect(fields.statedGross).toBe(-5995);
    expect(fields.warnings).not.toContain("Die Beträge laufen gegen die Richtung des Belegs");
  });

  it("fängt eine positiv gedruckte Gutschrift, deren Zeilen fälschlich plus tragen", () => {
    const fields = toFields(reineGutschrift("plus"));
    // Ohne den Hinweis liefe hier eine Vorsteuer von +6,38 € durchs Journal, obwohl die Gutschrift −6,38 € ausweist.
    expect(fields.warnings).toContain("Die Beträge laufen gegen die Richtung des Belegs");
  });

  it("warnt bei einer Rechnung, deren Beträge in die Gutschriftrichtung laufen", () => {
    // Keine Gutschrift laut Belegkopf, die Beträge ergeben aber ein Minus: Da stimmt die Auslesung nicht.
    const verdreht: Extraction = { ...beispielA, istGutschrift: false, brutto: "178.85" };
    expect(toFields(verdreht).warnings).toContain("Die Beträge laufen gegen die Richtung des Belegs");
  });

  it("gibt dem Gesamt laut Beleg das Vorzeichen der Beträge, nicht das des Kopfes", () => {
    // Die Beschreibung sagt: Gebucht wird die Summe der Beträge, das Gesamt laut Beleg trägt deren Vorzeichen.
    // Nimmt `statedGross` das Vorzeichen des Kopfes, fällt das in keinem anderen Fall auf, weil Kopf und Beträge
    // sonst dasselbe Vorzeichen tragen. Der Wert wird gespeichert und beim Storno weitergegeben.
    const verdreht: Extraction = { ...beispielA, istGutschrift: false, brutto: "178.85" };
    expect(toFields(verdreht).statedGross).toBe(-17885);
  });

  it("fällt auf, wenn eine Mischgutschrift alle Zeilen minus gibt", () => {
    // Der Fehler, den die Feldbeschreibung nahelegen könnte: Auf Beispiel A trägt die 19-%-Zeile fälschlich minus.
    // Dann mindert auch die Leistung den Aufwand, und die Vorsteuer wird negativ; die Summe passt nicht mehr zum
    // gedruckten Gesamtbetrag.
    const alleMinus: Extraction = {
      ...beispielA,
      betraege: [
        { steuersatz: "19", netto: "51.39", steuer: "9.76", vorzeichen: "minus" },
        { steuersatz: "0", netto: "240.00", steuer: "0.00", vorzeichen: "minus" },
      ],
    };
    const fields = toFields(alleMinus);
    expect(summe(fields, "tax")).toBe(-976);
    expect(fields.warnings).toContain("Summe aus Netto und Steuer weicht vom Gesamtbetrag ab");
  });

  it("knüpft die Vorzeichenregel an die Zeilen, nicht an den Beleg", () => {
    // `istGutschrift` ist auch bei einer Mischgutschrift wahr, also bei Beispiel A. Hinge die Regel am Beleg,
    // verlangte sie dort „alle Zeilen minus" und schriebe genau die negative Vorsteuer vor, die #2485 behebt.
    const beschreibung = extractionSchema.shape.betraege.element.shape.vorzeichen.description ?? "";
    for (const text of [EXTRACTION_INSTRUCTIONS, beschreibung]) {
      expect(text).toContain("alle Zeilen des Belegs Gutschriften");
      expect(text).not.toContain("Ist der ganze Beleg eine Gutschrift");
    }
  });

  it("warnt, wenn ein gedrucktes Minus auf vorzeichen: plus trifft", () => {
    // Beides zusammen widerspricht sich: gebucht würde die Zeile positiv, weil das Feld gilt, und stünde damit gegen
    // den Beleg. Der umgekehrte Fall (positiv gedruckt, Feld minus) ist auf einer Gutschrift normal und schweigt.
    const widerspruch: Extraction = {
      ...beispielB,
      betraege: [{ steuersatz: "19", netto: "-33.57", steuer: "-6.38", vorzeichen: "plus" }],
      brutto: "-39.95",
    };
    expect(toFields(widerspruch).warnings).toContain("Betrag zu 19 % steht mit Minus, trägt aber vorzeichen: plus");
  });

  it("warnt, wenn ein Steuersatz zweimal in den Beträgen steht", () => {
    // Das Formular speichert je Satz eine Zeile; hier gewinnt still die letzte. Wer zwei Zeilen liefert, meint zwei.
    const doppelt: Extraction = {
      ...beispielA,
      betraege: [
        { steuersatz: "19", netto: "51.39", steuer: "9.76", vorzeichen: "plus" },
        { steuersatz: "19", netto: "10.00", steuer: "1.90", vorzeichen: "plus" },
      ],
      brutto: "63.05",
    };
    expect(toFields(doppelt).warnings).toContain("Steuersatz 19 % steht zweimal in den Beträgen: bitte in einer Zeile zusammenfassen");
  });

  it("schweigt beim Rückfallhinweis, wenn eine Gutschrift nur eine Betragszeile ohne Vorzeichen hat", () => {
    // Eigener Fall mit `istGutschrift: true`: Nur dann ist `belegSign === -1`, und nur dann hängt der Hinweis an der
    // Schwelle `amounts.length > 1`. Bei einer einzigen Zeile ist der Rückfall unschädlich, weil keine zweite Zeile
    // kippen kann. Ohne die Schwelle im Code meldet `toFields` hier „alle Beträge“ — der Fall wäre dann rot.
    const eineZeile: Extraction = {
      ...grundlage,
      istGutschrift: true,
      betraege: [{ steuersatz: "19", netto: "33.57", steuer: "6.38" }],
      brutto: "39.95",
    };
    const fields = toFields(eineZeile);
    // Der Rückfall greift: die einzige Zeile folgt dem Belegkopf und wird minus.
    expect(fields.amounts).toEqual([{ taxRate: 1900, net: -3357, tax: -638 }]);
    expect(fields.warnings.filter((w) => w.startsWith("Vorzeichen der Zeilen fehlt"))).toEqual([]);
  });

  it("führt vorzeichen im JSON-Schema für OpenAI strict: true und Anthropic als Pflichtfeld, ohne ältere Antworten abzuweisen", () => {
    // OpenAI Structured Outputs (`strict: true`, extraction-openai.ts:142) verlangt, dass jeder Schlüssel aus
    // `properties` auch in `required` steht; sonst lehnt der Dienst `response_format` mit HTTP 400 ab und fällt
    // auf unstrukturierte Ausgaben zurück. Alle übrigen nachgetragenen Felder nutzen deshalb `.nullable().default(null)`.
    const openai = z.toJSONSchema(extractionSchema) as unknown as {
      properties: { betraege: { items: { properties: Record<string, unknown>; required?: string[] } } };
    };
    const openaiZeile = openai.properties.betraege.items;
    expect(openaiZeile.required).toEqual(expect.arrayContaining(Object.keys(openaiZeile.properties)));
    expect(openaiZeile.required).toContain("vorzeichen");

    const anthropic = betaZodOutputFormat(extractionSchema).schema as {
      properties: { betraege: { items: { $ref?: string; properties?: Record<string, unknown>; required?: string[] } } };
      $defs?: Record<string, { properties?: Record<string, unknown>; required?: string[] }>;
    };
    const refName = anthropic.properties.betraege.items.$ref?.replace(/^#\/\$defs\//, "");
    const anthropicZeile = refName ? anthropic.$defs?.[refName] : anthropic.properties.betraege.items;
    expect(anthropicZeile?.required).toContain("vorzeichen");

    // Ältere Antworten ohne `vorzeichen` bleiben trotzdem gültig und greifen über `null` auf den Rückfall zu.
    const ohneFeld = extractionSchema.parse(reineGutschrift());
    expect(ohneFeld.betraege.every((z) => z.vorzeichen === null)).toBe(true);
    const fields = toFields(ohneFeld);
    expect(summe(fields, "net")).toBe(-5357);
    expect(summe(fields, "tax")).toBe(-638);
    expect(fields.warnings).toEqual(["Vorzeichen der Zeilen fehlt: alle Beträge wurden nach dem Beleg gerichtet"]);
  });

  /*
   * #2790: Eine Position ohne ausgewiesene Umsatzsteuer gehört als eigener Satz 0 % auf den Beleg. Der Saldier-Satz der
   * Anweisung war für eine Leistung und eine Gutschrift desselben Satzes gedacht, nahm den Fall ohne Steuer aber nicht aus:
   * Stand die Gutschrift zwischen den Zeilen einer Leistung mit Steuer, wurde sie mit diesem Satz saldiert und hatte danach
   * keine eigene Zeile mehr. Die Summe traf den Beleg zwar genau (Fall 2 aus #2485), aber der Betrag lag auf einem
   * 19-%-Aufwandskonto, und die Steuer passte nicht mehr zum Netto.
   */
  describe("Position ohne Umsatzsteuer bleibt eine eigene Zeile (#2790)", () => {
    it("nimmt sie im Saldier-Satz der Anweisung aus", () => {
      expect(EXTRACTION_INSTRUCTIONS).toContain(
        "Stehen in einem Satz eine Leistung und eine Gutschrift mit demselben Steuersatz, trage sie hier als eine Zeile mit dem saldierten Betrag ein",
      );
      expect(EXTRACTION_INSTRUCTIONS).toContain("eine Position ohne ausgewiesene Umsatzsteuer gehört nicht dazu, führe sie als eigene Zeile zu 0 % auf");
      // Auch die Betragszeilen nennen die Ausnahme, nicht nur die Gutschrift: Beispiel B hat eine positive Position ohne Steuer
      expect(EXTRACTION_INSTRUCTIONS).toContain("eine Position ohne ausgewiesene Umsatzsteuer (Gutschrift, Leistung Dritter) neben Zeilen mit Steuer");
    });

    it("liefert Beispiel A mit drei Zeilen, die Gutschrift ungekürzt zu 0 %", () => {
      const fields = toFields(beispielA);
      expect(fields.positionen?.map((p) => [p.description, p.taxRate, p.net])).toEqual([
        ["Grundpreise", 1900, 5_038],
        ["Verbindungspreise", 1900, 101],
        // Nicht saldiert: die Gutschrift trägt ihren vollen Betrag, die 19-%-Zeilen bleiben bei 51,39 €
        ["Gutschriften", 0, -24_000],
      ]);
      // Keine Gegenprobe greift: die Zeilen je Satz treffen die Beträge des Belegs
      expect(fields.warnings.filter((w) => w.startsWith("Belegzeile"))).toEqual([]);
    });

    it("liefert Beispiel B mit zwei Zeilen, die Leistung Dritter zu 0 %", () => {
      const fields = toFields(beispielB);
      expect(fields.positionen?.map((p) => [p.taxRate, p.net])).toEqual([
        [1900, 3_357],
        [0, 2_000],
      ]);
      expect(fields.amounts.find((a) => a.taxRate === 0)).toEqual({ taxRate: 0, net: 2_000, tax: 0 });
    });

    /*
     * Eine Leistung Dritter (+20,00 €) und eine Gutschrift (−5,00 €), beide ohne Umsatzsteuer, neben einem Grundpreis zu
     * 19 %. Belegzeilen tragen kein eigenes Vorzeichen, toFields gibt ihnen das ihres Satzes. Zwei 0-%-Zeilen mit
     * verschiedener Richtung ergeben dann 25,00 € statt 15,00 €, und die Gegenprobe verwirft alle Zeilen, auch den
     * Grundpreis. Die Anweisung muss deshalb auch zu 0 % saldieren.
     */
    it("saldiert auch zu 0 %: Leistung Dritter und Gutschrift ohne Umsatzsteuer werden eine Zeile", () => {
      const beleg: Extraction = {
        ...grundlage,
        betraege: [
          { steuersatz: "19", netto: "39.95", steuer: "7.59", vorzeichen: "plus" },
          { steuersatz: "0", netto: "15.00", steuer: "0.00", vorzeichen: "plus" },
        ],
        brutto: "62.54",
      };
      const unsaldiert = toFields({
        ...beleg,
        positionen: [
          { beschreibung: "Grundpreis", steuersatz: "19", netto: "39.95" },
          { beschreibung: "Leistungen Dritter", steuersatz: "0", netto: "20.00" },
          { beschreibung: "Gutschrift", steuersatz: "0", netto: "-5.00" },
        ],
      });
      expect(unsaldiert.positionen).toBeUndefined();
      expect(unsaldiert.warnings.some((w) => w.startsWith("Belegzeilen passen nicht zur Summe bei 0 %"))).toBe(true);
      const saldiert = toFields({
        ...beleg,
        positionen: [
          { beschreibung: "Grundpreis", steuersatz: "19", netto: "39.95" },
          { beschreibung: "Leistungen Dritter abzüglich Gutschrift", steuersatz: "0", netto: "15.00" },
        ],
      });
      expect(saldiert.positionen?.map((p) => [p.taxRate, p.net])).toEqual([
        [1900, 3_995],
        [0, 1_500],
      ]);
      // Deshalb verlangt die Anweisung den Saldo je Satz auch zu 0 %, in den Beträgen wie in den Zeilen
      expect(EXTRACTION_INSTRUCTIONS).toContain("saldiere dann je Satz, auch zu 0 %");
      expect(EXTRACTION_INSTRUCTIONS).toContain("stehen beide ohne Umsatzsteuer da, saldiere sie in der einen Zeile zu 0 %");
    });
  });
});
