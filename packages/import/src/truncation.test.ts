import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { guessHeaderRow, parseMappedStatement, readBankCsv, suggestBankMapping } from "./bank-zuordnung/index.ts";
import { detectStatementFormat, parseStatement, StatementParseError } from "./index.ts";

/*
 * Bricht der Download einer CSV-Datei ab, endet sie mitten in einer Zeile. Haben nimmt eine solche Datei nicht ohne Warnung
 * an, sonst entstünde aus „-15,00“ ein Umsatz über −1,00 € (#4420).
 */

const bytes = (text: string) => new TextEncoder().encode(text);
const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../test-fixtures/${name}`, import.meta.url)));

const DKB_KOPF = `"Girokonto";"DE02120300000000202051"
"Kontostand vom 30.09.2026:";"100,00 EUR"
""
"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"`;
const DKB_VOLL = `${DKB_KOPF}
"29.09.26";"29.09.26";"Gebucht";"Alex Beispiel";"Hosting AG";"Rechnung 1";"Ausgang";"DE44500105175407324931";"-11,90";"";"";""
"28.09.26";"28.09.26";"Gebucht";"Alex Beispiel";"Papier GmbH";"Rechnung 2";"Ausgang";"DE75512108001245126199";"-15,00";"";"";""`;

const C24_KOPF =
  "Transaktionstyp,Buchungsdatum,Karteneinsatz,Betrag,Zahlungsempfänger,IBAN,BIC,Verwendungszweck,Beschreibung,Kontonummer,Kontoname,Kategorie,Unterkategorie,Bargeldabhebung";
const C24_ZEILE = 'Zinszahlung,01.10.2026,,"0,01 €",C24 Bank,,,,,1234567890,Geschäft,Einkommen,Kapitalerträge';

describe("Datei eines bekannten Formats, die mitten in einer Zeile endet (#4420)", () => {
  it("lehnt sie ab, statt aus „-15,00“ einen Umsatz über −1,00 € zu machen", () => {
    expect(parseStatement(bytes(DKB_VOLL)).transactions.map((t) => t.amount)).toEqual([-1190, -1500]);
    const abgebrochen = DKB_VOLL.slice(0, DKB_VOLL.indexOf("-15,00") + 2);
    expect(() => parseStatement(bytes(abgebrochen))).toThrow(StatementParseError);
    expect(() => parseStatement(bytes(abgebrochen))).toThrow(/bricht in Zeile 6 ab.*nicht vollständig heruntergeladen.*nichts übernommen/);
    // Sonst böte der Import für die Datei die Spaltenzuordnung an
    expect(detectStatementFormat(bytes(abgebrochen))).toBe("dkb-csv");
  });

  it("nennt fehlende Spalten, auch wenn kein Anführungszeichen offen ist", () => {
    const abgebrochen = DKB_VOLL.slice(0, DKB_VOLL.lastIndexOf('"-15,00"') + '"-15,00"'.length);
    expect(() => parseStatement(bytes(abgebrochen))).toThrow(/bricht in Zeile 6 ab \(9 statt 12 Spalten\)/);
  });

  it("nimmt eine vollständige Datei ohne Zeilenumbruch am Ende", () => {
    expect(DKB_VOLL.endsWith("\n")).toBe(false);
    expect(parseStatement(bytes(DKB_VOLL)).transactions).toHaveLength(2);
    expect(parseStatement(bytes(`${DKB_VOLL}\n`)).transactions).toHaveLength(2);
    expect(parseStatement(bytes(`${DKB_VOLL}\r\n\r\n`)).transactions).toHaveLength(2);
  });

  it("nimmt Zeilen, die in jeder Datei der Bank eine Spalte kürzer sind als der Kopf, auch eine einzige (C24)", () => {
    expect(parseStatement(bytes(`${C24_KOPF}\n${C24_ZEILE}`)).transactions).toHaveLength(1);
    expect(() => parseStatement(bytes(`${C24_KOPF}\n${C24_ZEILE.slice(0, C24_ZEILE.lastIndexOf(","))}`))).toThrow(/bricht in Zeile 2 ab/);
  });

  it("nimmt eine einzige Zeile mit leerer letzter Spalte, auch wenn der Kopf ganz in Anführungszeichen steht (N26)", () => {
    const [kopf, , zeile] = new TextDecoder().decode(fixture("n26.csv")).split(/\r?\n/);
    expect(zeile).toMatch(/,$/);
    expect(parseStatement(bytes(`${kopf}\n${zeile}`)).transactions).toHaveLength(1);
  });

  it("nimmt eine Datei mit Leerzeichen hinter dem letzten Zeilenumbruch", () => {
    expect(parseStatement(bytes(`${DKB_VOLL}\n `)).transactions).toHaveLength(2);
  });

  it("sagt, wenn der Kontostand am Ende der Datei fehlt (Deutsche Bank)", () => {
    const text = new TextDecoder().decode(fixture("deutsche-bank-group.csv"));
    const ohneFuss = text.slice(0, text.lastIndexOf("Kontostand;"));
    const s = parseStatement(bytes(ohneFuss));
    expect(s.closingBalance).toBeUndefined();
    expect(s.warnings).toContain("Die Zeile „Kontostand“ am Ende der Datei fehlt, vermutlich ist die Datei unvollständig. Salden werden nicht übernommen.");
  });

  it("sagt, wenn Alter und Neuer Kontostand nicht aufgehen, weil die letzte Zeile ganz fehlt (Swan)", () => {
    const voll = new TextDecoder().decode(fixture("swan.csv")).trimEnd();
    const fehlt = "Alter und neuer Kontostand gehen nicht mit den Umsätzen auf; vermutlich fehlen Umsätze in der Datei.";
    expect(parseStatement(bytes(voll)).warnings).not.toContain(fehlt);
    expect(parseStatement(bytes(voll.slice(0, voll.lastIndexOf("\n")))).warnings).toContain(fehlt);
  });

  it("hält einen vorgemerkten Umsatz nicht für gebucht, wenn der Status dahinter fehlt (BW-Bank)", () => {
    const voll = fixture("bw-bank-camt.csv");
    const bisZumStatus = voll.slice(0, new TextDecoder("windows-1252").decode(voll).lastIndexOf('"Umsatz vorgemerkt"'));
    expect(() => parseStatement(bisZumStatus)).toThrow(/bricht in Zeile \d+ ab \(die letzte Spalte ist leer\)/);
  });

  const PAYPAL_KOPF = `"Datum","Uhrzeit","Zeitzone","Name","Typ","Status","Währung","Brutto","Gebühr","Netto","Transaktionscode","Auswirkung auf Guthaben"`;
  const PAYPAL_ZEILE = `"12.02.2026","09:14:02","MEZ","Versand GmbH","Allgemeine Autorisierung","Ausstehend","EUR","-6,99","0,00","-6,99","1AA","Memo"`;

  it("hält eine Vormerkung nicht für einen Umsatz, wenn „Memo“ dahinter fehlt (PayPal)", () => {
    const voll = `${PAYPAL_KOPF}\n${PAYPAL_ZEILE}`;
    expect(parseStatement(bytes(voll)).transactions).toEqual([]);
    expect(() => parseStatement(bytes(voll.slice(0, voll.lastIndexOf('"Memo"'))))).toThrow(/bricht in Zeile 2 ab \(die letzte Spalte ist leer\)/);
  });

  it("bucht nicht den Nettobetrag, wenn der Betrag mit Kosten dahinter fehlt (eBay)", () => {
    const voll = `"Transaktionsdatum";"Typ";"Bestellnummer";"Betrag abzügl. Kosten";"Auszahlungsnr.";"Transaktionsbetrag (inkl. Kosten)"\n"03.10.2026";"Bestellung";"12-1";"8,50";"";"10,00"`;
    expect(parseStatement(bytes(voll)).transactions.map((t) => t.amount)).toEqual([1000, -150]);
    expect(() => parseStatement(bytes(voll.slice(0, voll.lastIndexOf('"10,00"'))))).toThrow(/bricht in Zeile 2 ab/);
  });

  it.each(["ing.csv", "consorsbank.csv"])("%s: lehnt eine Datei ab, die in der Währung endet", (name) => {
    const voll = fixture(name).slice(0, fixture(name).findLastIndex((b) => b !== 0x0a && b !== 0x0d) + 1);
    expect(parseStatement(voll).transactions.at(-1)!.currency).toBe("EUR");
    expect(() => parseStatement(voll.slice(0, -1))).toThrow(/\(die Währung „EU“ hört mittendrin auf\)/);
    expect(() => parseStatement(voll.slice(0, -3))).toThrow(/\(die Währung fehlt\)/);
  });

  it.each([
    ["ing.csv", "119,50;"],
    ["consorsbank-9spalten.csv", "-49,00;"],
  ])("%s: lehnt eine Datei mit einer einzigen Zeile ab, der die Währung fehlt", (name, schnitt) => {
    const text = new TextDecoder("windows-1252").decode(fixture(name));
    const abgebrochen = text.slice(0, text.indexOf(schnitt) + schnitt.length);
    expect(abgebrochen.endsWith(schnitt)).toBe(true);
    expect(() => parseStatement(new Uint8Array(Buffer.from(abgebrochen, "latin1")), name)).toThrow("die Währung fehlt");
  });

  it("übergeht eine leere Zeile, wenn sie die Spalten der Zeilen darüber zählt", () => {
    const [kopf, ...zeilen] = DKB_VOLL.split('\n"29.09.26"');
    const abgebrochen = `${kopf}\n"29.09.26"${zeilen[0]!.split("\n")[0]}\n\n"28.09.26";"28.09.26";"Gebucht";"Alex Beispiel";"Papier GmbH";"Rechnung 2";"Ausgang";"DE75512108001245126199";"-15,00"`;
    expect(() => parseStatement(bytes(abgebrochen), "dkb.csv")).toThrow("9 statt 12 Spalten");
  });

  it("lehnt eine Datei ab, die mitten in einem Umlaut endet", () => {
    const voll = new TextDecoder("windows-1252").decode(fixture("commerzbank.csv")).trimEnd();
    const zeile = voll.slice(voll.lastIndexOf("\n") + 1);
    const mitUmlaut = bytes(`${voll}\n${zeile.slice(0, zeile.lastIndexOf(";") + 1)}Büro ü`);
    expect(() => parseStatement(mitUmlaut.slice(0, -1))).toThrow(/\(das letzte Zeichen ist unvollständig\)/);
  });

  const FORMATE = [
    "dkb-neu.csv",
    "dkb-alt.csv",
    "n26.csv",
    "n26-alt.csv",
    "ing.csv",
    "c24.csv",
    "consorsbank.csv",
    "consorsbank-9spalten.csv",
    "volksbank.csv",
    "swan.csv",
    "commerzbank.csv",
    "bw-bank-camt.csv",
    "deutsche-bank-group.csv",
    "deutsche-bank-group-alt.csv",
    "etsy-de.csv",
    "etsy-en.csv",
    "amazon-settlement.txt",
  ];

  it.each(FORMATE)("%s: an keiner Stelle der letzten Zeile abgebrochen entsteht ein falscher Betrag", (name) => {
    const voll = fixture(name);
    const betraege = (datei: Uint8Array) => {
      try {
        return parseStatement(datei).transactions.map((t) => t.amount);
      } catch (error) {
        if (error instanceof StatementParseError) return null;
        throw error;
      }
    };
    const erwartet = betraege(voll)!;
    const ende = voll.findLastIndex((b) => b !== 0x0a && b !== 0x0d) + 1;
    const beginn = voll.lastIndexOf(0x0a, ende - 1) + 1;
    const falsch = Array.from({ length: ende - beginn - 1 }, (_, i) => beginn + 1 + i).filter((stelle) => {
      const gelesen = betraege(voll.slice(0, stelle));
      return gelesen?.some((betrag, i) => betrag !== erwartet[i]);
    });
    expect(falsch).toEqual([]);
  });
});

describe("Datei mit zugeordneten Spalten, die mitten in einer Zeile endet (#4420)", () => {
  const lies = (text: string) => {
    const datei = readBankCsv(bytes(text));
    if ("error" in datei) throw new Error(datei.error);
    const kopf = guessHeaderRow(datei.records);
    return parseMappedStatement(datei.records, kopf, suggestBankMapping(datei.records, kopf));
  };
  const ohneBetrag = (text: string) => {
    const gelesen = lies(text);
    return { betraege: gelesen.statement?.transactions.map((t) => t.amount), warnungen: gelesen.statement?.warnings };
  };

  it("übernimmt die abgebrochene Zeile nicht und nennt sie", () => {
    const voll = `Buchungstag;Empfänger;Betrag;Währung\n01.10.2026;Hosting AG;-11,90;EUR\n02.10.2026;Papier GmbH;-15,00;EUR`;
    expect(ohneBetrag(voll).betraege).toEqual([-1190, -1500]);
    const { betraege, warnungen } = ohneBetrag(voll.slice(0, voll.indexOf("-15,00") + 2));
    expect(betraege).toEqual([-1190]);
    expect(warnungen).toEqual([expect.stringMatching(/^Zeile 3 nicht übernommen: Die Datei bricht hier ab \(3 statt 4 Spalten\)/)]);
  });

  it("erkennt den Abbruch im Betrag auch, wenn er in der letzten Spalte steht", () => {
    const voll = `Buchungstag;Empfänger;Betrag\n01.10.2026;Hosting AG;-11,90\n02.10.2026;Papier GmbH;-1.234,56`;
    expect(ohneBetrag(voll).betraege).toEqual([-1190, -123456]);
    const beginn = voll.lastIndexOf(";") + 1;
    for (const stelle of Array.from({ length: voll.length - beginn }, (_, i) => beginn + i)) {
      expect(ohneBetrag(voll.slice(0, stelle)).betraege, voll.slice(beginn, stelle)).toEqual([-1190]);
    }
    expect(ohneBetrag(voll.slice(0, -1)).warnungen).toEqual([expect.stringContaining("der Wert „-1.234,5“ hört mittendrin auf")]);
  });

  it("erkennt den Abbruch in einem Datum in der letzten Spalte", () => {
    const voll = `Empfänger;Betrag;Buchungstag\nHosting AG;-11,90;01.10.2026\nPapier GmbH;-15,00;02.10.2026`;
    expect(ohneBetrag(voll).betraege).toEqual([-1190, -1500]);
    expect(ohneBetrag(voll.slice(0, -2)).betraege).toEqual([-1190]);
  });

  it("hält einen kurzen Betrag für vollständig, wenn die Zeile zu Ende ist oder die Bank Beträge verschieden lang schreibt", () => {
    const kopf = "Buchungstag;Empfänger;Betrag\n01.10.2026;Hosting AG;-11,90";
    expect(ohneBetrag(`${kopf}\n02.10.2026;Papier GmbH;-15\n`).betraege).toEqual([-1190, -1500]);
    expect(ohneBetrag(`${kopf}\n02.10.2026;Papier GmbH;"-15"`).betraege).toEqual([-1190, -1500]);
    expect(ohneBetrag(`${kopf}\n02.10.2026;Papier GmbH;-15,5\n03.10.2026;Papier GmbH;-15`).betraege).toEqual([-1190, -1550, -1500]);
  });

  const spalten = (kopf: string, werte: string[]) => [kopf, ...werte.map((wert, i) => `0${i + 1}.10.2026;Hosting AG;${wert}`)].join("\n");
  const betragLetzter = (...werte: string[]) => ohneBetrag(spalten("Buchungstag;Empfänger;Betrag", werte));

  it.each([
    ["einzige Zeile", ["-1"]],
    ["verschieden lange Beträge", ["-11,90", "4760", "-1"]],
    ["ganze Beträge", ["500", "800", "1.2"]],
    ["nachgestelltes Minus nur manchmal", ["11,90-", "20,00", "15,00"]],
    ["nachgestelltes Minus und Währung nur manchmal", ["11,90-  EUR", "20,00", "15,00"]],
  ])("bittet um einen Vergleich, wenn dem letzten Betrag der Abbruch nicht anzusehen ist: %s", (_fall, werte) => {
    const { betraege, warnungen } = betragLetzter(...werte);
    expect(betraege).toHaveLength(werte.length);
    expect(warnungen).toEqual([expect.stringContaining(`endet in Zeile ${werte.length + 1} hinter „${werte.at(-1)}“ ohne Zeilenumbruch`)]);
    expect(ohneBetrag(`${spalten("Buchungstag;Empfänger;Betrag", werte)}\n`).warnungen).toEqual([]);
  });

  it.each([
    ["gleich viele Nachkommastellen", ["-11,90", "-1.234,56"]],
    ["mehr Nachkommastellen als darüber", ["500", "1.200", "12,50"]],
    ["nachgestelltes Minus", ["11,90-", "15,00-"]],
    ["nachgestelltes Minus vor der Währung", ["11,90- EUR", "15,00- EUR"]],
    ["Eingang mit Währung nach lauter Ausgängen", ["11,90- EUR", "12,00- EUR", "300,00 EUR"]],
    ["Eingänge und Ausgänge mit Währung", ["11,90- eur", "12,00  eur", "300,00 eur"]],
    ["Währung nur hinter manchen Beträgen", ["-11,90 EUR", "4.760,00", "12,50"]],
  ])("sagt nichts, wenn der letzte Betrag vollständig ist: %s", (_fall, werte) => {
    const { betraege, warnungen } = betragLetzter(...werte);
    expect(betraege).toHaveLength(werte.length);
    expect(warnungen).toEqual([]);
  });

  it.each([
    ["11,90-", -1190],
    ["11,90- EUR", -1190],
    ["11,90 EUR", 1190],
  ])("macht aus einem Ausgang keinen Eingang, wenn das nachgestellte Minus fehlt: %s", (davor, betrag) => {
    const { betraege, warnungen } = betragLetzter(davor, "15,00");
    expect(betraege).toEqual([betrag]);
    expect(warnungen).toEqual([expect.stringContaining("der Wert „15,00“ hört mittendrin auf")]);
  });

  it("nennt den Ausweg für eine vollständige Datei: ein Zeilenumbruch am Ende", () => {
    const werte = ["-11,90", "-15,25", "4760"];
    expect(betragLetzter(...werte)).toEqual({
      betraege: [-1190, -1525],
      warnungen: [expect.stringContaining("ist sie vollständig, füge am Ende einen Zeilenumbruch an")],
    });
    expect(ohneBetrag(`${spalten("Buchungstag;Empfänger;Betrag", werte)}\n`)).toEqual({ betraege: [-1190, -1525, 476000], warnungen: [] });
  });

  it("nimmt einen Betrag nicht in Euro an, wenn die Währung dahinter fehlt", () => {
    const voll = `Buchungstag;Empfänger;Betrag;Währung\n01.10.2026;Hosting AG;-11,90;EUR\n02.10.2026;Papier GmbH;-15,00;USD`;
    expect(ohneBetrag(voll).betraege).toEqual([-1190]);
    const { betraege, warnungen } = ohneBetrag(voll.slice(0, -3));
    expect(betraege).toEqual([-1190]);
    expect(warnungen).toEqual([expect.stringContaining("die Währung fehlt")]);
  });

  it.each([
    ["einzige Zeile", "", [-1500], ["hinter „-15,00“ ohne Zeilenumbruch"]],
    [
      "darüber nur manchmal",
      "01.10.2026;Hosting AG;-11,90;EUR\n01.10.2026;Hosting AG;-12,90;\n",
      [-1190, -1290, -1500],
      ["hinter „-15,00“ ohne Zeilenumbruch"],
    ],
    ["darüber nie", "01.10.2026;Hosting AG;-11,90;\n", [-1190, -1500], []],
  ])("übernimmt eine Zeile mit leerer Währung und bittet um einen Vergleich, wenn sie fehlen könnte: %s", (_fall, davor, betraege, hinweise) => {
    expect(ohneBetrag(`Buchungstag;Empfänger;Betrag;Währung\n${davor}02.10.2026;Papier GmbH;-15,00;`)).toEqual({
      betraege,
      warnungen: hinweise.map((h) => expect.stringContaining(h)),
    });
  });

  it.each(["02.10.2026", "02/10/2026", "2026-10-02", "2026-10-02T12:30:00"])("sagt nichts zu einem vollständigen Tag in der einzigen Zeile: %s", (tag) => {
    expect(ohneBetrag(`Empfänger;Betrag;Buchungstag\nPapier GmbH;-15,00;${tag}`)).toEqual({ betraege: [-1500], warnungen: [] });
  });

  it("nimmt eine letzte Zeile, die wie jede darüber kürzer ist als der Kopf", () => {
    const voll = `Buchungstag;Betrag;Empfänger;Notiz\n01.10.2026;-11,90;"Hosting AG"\n02.10.2026;-15,00;"Papier GmbH"`;
    expect(ohneBetrag(voll)).toEqual({ betraege: [-1190, -1500], warnungen: [] });
  });

  it("liest die übrigen Zeilen richtig, wenn die Datei mitten in einem Umlaut endet", () => {
    const voll = bytes(`Buchungstag;Betrag;Empfänger\n01.10.2026;-11,90;Büro Müller\n02.10.2026;-15,00;Grü`);
    const datei = readBankCsv(voll.slice(0, -1));
    if ("error" in datei) throw new Error(datei.error);
    expect(datei.encoding).toBe("utf-8");
    const { statement } = parseMappedStatement(datei.records, 0, suggestBankMapping(datei.records, 0));
    expect(statement!.transactions.map((t) => t.counterpartyName)).toEqual(["Büro Müller"]);
    expect(statement!.warnings).toEqual([expect.stringContaining("das letzte Zeichen ist unvollständig")]);
  });

  it("vergleicht nur mit Zeilen, die dort einen Wert haben, und übergeht leere Zeilen", () => {
    const kopf = "Buchungstag;Empfänger;Soll;Haben\n01.10.2026;Hosting AG;11,90;\n;;;\n02.10.2026;Kundin A;;300,00";
    expect(ohneBetrag(kopf).warnungen).toEqual([expect.stringContaining("hinter „300,00“ ohne Zeilenumbruch")]);
    expect(ohneBetrag(`${kopf}\n03.10.2026;Kundin B;;250,00`)).toEqual({ betraege: [-1190, 30000, 25000], warnungen: [] });
    expect(ohneBetrag(`${kopf}\n03.10.2026;Kundin B;;2`).betraege).toEqual([-1190, 30000]);
  });

  it("erkennt den Abbruch auch in einem Betrag mit Währung dahinter", () => {
    expect(betragLetzter("-11,90 €", "-15,00 €")).toEqual({ betraege: [-1190, -1500], warnungen: [] });
    expect(betragLetzter("-11,90 €", "-15,0").betraege).toEqual([-1190]);
  });

  it("übernimmt keine Zeile mit offenem Anführungszeichen", () => {
    const voll = `"Buchungstag";"Betrag";"Zweck"\n"01.10.2026";"-11,90";"Rechnung 1"\n"02.10.2026";"-15,00";"Rechnung 2"`;
    const { betraege, warnungen } = ohneBetrag(voll.slice(0, -3));
    expect(betraege).toEqual([-1190]);
    expect(warnungen).toHaveLength(1);
  });

  it("nennt auch eine letzte Zeile, von der nur das Anführungszeichen da ist", () => {
    const { betraege, warnungen } = ohneBetrag(`"Buchungstag";"Betrag"\n"01.10.2026";"-11,90"\n"`);
    expect(betraege).toEqual([-1190]);
    expect(warnungen).toHaveLength(1);
  });

  it("lässt den Hinweis zu einer Fußzeile, wie er war", () => {
    const { betraege, warnungen } = ohneBetrag(`Buchungstag;Empfänger;Betrag;Währung\n01.10.2026;Hosting AG;-11,90;EUR\nKontostand;88,10`);
    expect(betraege).toEqual([-1190]);
    expect(warnungen).toEqual(["Zeile 3 nicht übernommen: Buchungstag „Kontostand“ ist kein Datum. Der Betrag fehlt."]);
  });
});
