import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { arbeitszimmerAufstellung, type AufstellungKostenzeile } from "@haben/core";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { arbeitszimmerAufstellungPdfData, buildArbeitszimmerAufstellungPdf } from "./arbeitszimmer-aufstellung.ts";

/*
 * Das Blatt der Jahresaufstellung (#2934) als PDF: Es entsteht, der Text ist extrahierbar, und was auf dem Blatt steht, ist
 * die Summe, die die reine Funktion geliefert hat. Keine Zahl der Vorlage entsteht aus einer eigenen Rechnung.
 */

function pdfText(pdf: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), "haben-arbeitszimmer-"));
  try {
    writeFileSync(join(dir, "aufstellung.pdf"), pdf);
    return execFileSync("pdftotext", ["-layout", join(dir, "aufstellung.pdf"), "-"], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Wörter des PDF mit Lage (pdftotext -bbox), um die Spalten der Tabelle zu prüfen */
function pdfWoerter(pdf: Uint8Array): { text: string; xMin: number; xMax: number; y: number }[] {
  const dir = mkdtempSync(join(tmpdir(), "haben-arbeitszimmer-"));
  try {
    writeFileSync(join(dir, "aufstellung.pdf"), pdf);
    const html = execFileSync("pdftotext", ["-bbox", join(dir, "aufstellung.pdf"), "-"], { encoding: "utf8" });
    return [...html.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="[\d.]+">([^<]*)<\/word>/g)].map((m) => ({
      xMin: Number(m[1]),
      y: Number(m[2]),
      xMax: Number(m[3]),
      text: m[4]!,
    }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const flaeche = { arbeitszimmer: 16, wohnung: 48, prozent: 3_334 };
/** Das Zimmer nach dem Umzug: 20 von 48 qm, 41,67 % betrieblich (aufgerundet) */
const zimmerHinten = { arbeitszimmer: 20, wohnung: 48, prozent: 4_167 };

function zeile(over: Partial<AufstellungKostenzeile> = {}): AufstellungKostenzeile {
  return {
    bezeichnung: "Miete Arbeitszimmer",
    beleg: "MB-1",
    datum: "2026-02-10",
    netto: 33_340,
    steuer: 6_335,
    betrieblich: 33_340,
    privat: 66_660,
    konto: "4288",
    zeile: "E6003101",
    flaeche,
    ...over,
  };
}

/*
 * Der Hauptfall des Blattes (#3000): nur Belege, zwei Flächen in einem Jahr — vor und nach einem Umzug. Den gemischten
 * Fall, Pauschale und Belege im selben Jahr, sperrt die Jahreserklärung (`arbeitszimmerIssues` in
 * `apps/web/src/server/modules/jahreserklaerung/arbeitszimmer-hinweise.ts`); er kommt auf dem Blatt nicht vor und hat
 * deshalb auch hier keinen Fall.
 */
const aufstellung = () =>
  arbeitszimmerAufstellung({
    jahr: 2026,
    kosten: [
      // Fläche vorne (16 von 48 qm): Februar und März
      zeile(),
      zeile({ datum: "2026-03-10", betrieblich: 12_000, privat: 36_000, bezeichnung: "Abschlag März" }),
      // Fläche hinten (20 von 48 qm): September und Dezember
      zeile({ beleg: "MB-2", datum: "2026-09-10", flaeche: zimmerHinten, betrieblich: 10_000, privat: 14_000, bezeichnung: "Miete ab September" }),
      zeile({ beleg: "MB-3", datum: "2026-12-10", flaeche: zimmerHinten, betrieblich: 10_000, privat: 14_000, bezeichnung: "Miete Dezember" }),
    ],
    pauschale: null,
  });

describe("Jahresaufstellung Arbeitszimmer als PDF", () => {
  it("formatiert Fläche je Zeile und die Summe je Abschnitt aus den gelieferten Zahlen", () => {
    const d = arbeitszimmerAufstellungPdfData(aufstellung(), "Testfirma", "2026-12-31");
    // Erster Abschnitt: Februar bis März auf der Fläche vorne, eigene Summe
    expect(d.bloecke[0]!.titel).toBe("Februar bis März · 16,00 von 48,00 qm");
    expect(d.bloecke[0]!.zeilen[0]!.flaeche).toBe("16,00 von 48,00 qm");
    expect(d.bloecke[0]!.zeilen[0]!.prozent).toBe("33,34 %");
    expect(d.bloecke[0]!.summeBetrieblich).toBe("453,40");
    expect(d.bloecke[0]!.summePrivat).toBe("1.026,60");
    expect(d.bloecke[0]!.zeilen[0]!.vermerk).toBe("333,40 € netto · 63,35 € USt");
    // Konto und Kennzahl stehen einmal im Kopf, nicht in jedem Zeilenvermerk (#3528)
    expect(d.kontenZeile).toBe("Konto 4288 · Anlage EÜR E6003101");
    // Zweiter Abschnitt: September bis Dezember auf der Fläche hinten, mit der eigenen Summe
    expect(d.bloecke[1]!.titel).toBe("September bis Dezember · 20,00 von 48,00 qm");
    expect(d.bloecke[1]!.zeilen[0]!.flaeche).toBe("20,00 von 48,00 qm");
    expect(d.bloecke[1]!.zeilen[0]!.prozent).toBe("41,67 %");
    expect(d.bloecke[1]!.summeBetrieblich).toBe("200,00");
    expect(d.bloecke[1]!.summePrivat).toBe("280,00");
    expect(d.unterzeile).toContain(
      "Die USt ist die Umsatzsteuer der Position oder bei einer Abrechnung des betrieblichen Anteils am Saldo, nicht der abziehbare Teil (§ 15 Abs. 4 UStG)",
    );
    // Zwei Abschnitte, sonst nichts: kein Block über beide Flächen
    expect(d.bloecke).toHaveLength(2);
    expect(d.erstellt).toBe("Erstellt am 31.12.2026");
  });

  it("erzeugt ein PDF/A mit Text, in dem beide Abschnitte und ihre Summen stehen", async () => {
    const pdf = buildArbeitszimmerAufstellungPdf(aufstellung(), "Testfirma", "2026-12-31");
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    expect(pdf.byteLength).toBeGreaterThan(1_000);
    const doc = await PDFDocument.load(pdf);
    // Fenstertitel wie bei der BWA: Titel und Betrieb, damit das Blatt in einem PDF-Betrachter zuzuordnen ist
    expect(doc.getTitle()).toBe("Jahresaufstellung häusliches Arbeitszimmer 2026 Testfirma");
    expect(doc.getPageCount()).toBe(1);

    const text = pdfText(pdf);
    // Der Umbruch einer Tabellenzelle darf die Zusicherung nicht reißen: über den zusammengefassten Text prüfen
    const flach = text.replace(/\s+/g, " ");
    expect(text).toContain("Jahresaufstellung häusliches Arbeitszimmer 2026");
    // Die Abschnitte kommen aus den Belegen: je Fläche erster und letzter Monat, zwei Flächen (#3000)
    expect(flach).toContain("Zeitraum Februar bis März · 16,00 von 48,00 qm");
    expect(flach).toContain("Summe Februar bis März · 16,00 von 48,00 qm");
    expect(flach).toContain("Zeitraum September bis Dezember · 20,00 von 48,00 qm");
    expect(flach).toContain("Summe September bis Dezember · 20,00 von 48,00 qm");
    expect(text).toContain("453,40");
    expect(text).toContain("1.026,60");
    expect(text).toContain("200,00");
    expect(text).toContain("280,00");
    expect(text).toContain("E6003101");
    // #3523: Der Kasten nennt die gewählte Abzugsmethode (hier nur tatsächliche Kosten), nicht „zeigt beide getrennt“
    expect(flach).toContain(
      "Gewählte Abzugsmethode für 2026: Tatsächliche Aufwendungen gemäß § 4 Abs. 5 Satz 1 Nr. 6b EStG. Die Jahrespauschale wird nicht in Anspruch genommen.",
    );
    expect(flach).not.toContain("zeigt beide getrennt");
    // #3528: Konto und Kennzahl stehen einmal im Kopf, nicht in jedem Zeilenvermerk
    expect(flach).toContain("Konto 4288 · Anlage EÜR E6003101");
    expect(flach).not.toContain("4288 · E6003101 ·");
    // Jeder Abschnitt trägt seine eigene Summe: eine Summe über beide Flächen gibt es nicht
    expect(text).not.toContain("653,40");
    expect(text).not.toContain("1.306,60");
  });

  // #3523: Beides im selben Jahr gebucht (Fehlerfall, den `arbeitszimmerIssues` sperrt): getrennt zeigen, nicht addieren
  it("zeigt im Fehlerfall beider Wege den trennenden Satz und addiert sie nicht", () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [zeile()],
      pauschale: { betrag: 63_000, monate: [1, 2, 3, 4, 5, 6, 9, 10, 11, 12] },
    });
    const text = pdfText(buildArbeitszimmerAufstellungPdf(a, "Testfirma", "2026-12-31")).replace(/\s+/g, " ");
    expect(text).toContain("dieses Blatt zeigt beide getrennt und addiert sie nicht");
    expect(text).toContain("In die Zeile E6003101 gehört nur eines von beidem");
    expect(text).not.toContain("Gewählte Abzugsmethode");
  });

  // N3 (#3000): Die Pauschale steht auf dem Blatt, wie sie gebucht ist; 1.260 € und 105 € stehen nur im Gesetzeszitat
  it("N3: zeigt die gebuchte Pauschale und rechnet 1.260 € und 105 € nicht nach", async () => {
    // Nur die Pauschale, keine Belege im selben Jahr: den gemischten Zustand sperrt die Jahreserklärung.
    // Neun gebuchte Monate, gebucht sind 1.050,00 € — nach der Regel wären es 9 × 105,00 € = 945,00 €. Genau diese
    // Abweichung zeigt, dass das Blatt den gebuchten Betrag nimmt und nicht den Satz nachrechnet.
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [],
      pauschale: { betrag: 105_000, monate: [1, 2, 3, 4, 5, 6, 10, 11, 12] },
    });
    const d = arbeitszimmerAufstellungPdfData(a, "Testfirma", "2026-12-31");
    expect(d.pauschale?.betrag).toBe("1.050,00");
    expect(d.pauschale?.monate).toBe("1, 2, 3, 4, 5, 6, 10, 11, 12");
    // Der Satz bleibt wörtlich (§ 4 Abs. 5 Satz 1 Nr. 6b Sätze 3 und 4 EStG); seine Zahlen sind die des Gesetzes
    expect(d.pauschale?.satz).toContain("Die Jahrespauschale beträgt 1.260 € im Jahr und ermäßigt sich um 105 €");
    expect(d.pauschale?.satz).toContain("§ 4 Abs. 5 Satz 1 Nr. 6b Sätze 3 und 4 EStG");
    // Ohne Kostenzeilen nennt der Kopf die Anlage-EÜR-Kennzahl ohne Konto, damit sie auf dem Blatt nicht fehlt (#3528)
    expect(d.kontenZeile).toBe("Anlage EÜR E6003101");

    const text = pdfText(buildArbeitszimmerAufstellungPdf(a, "Testfirma", "2026-12-31"));
    expect(text).toContain("Jahrespauschale 2026, gebuchte Monate: 1, 2, 3, 4, 5, 6, 10, 11, 12");
    expect(text).toContain("Anlage EÜR E6003101");
    expect(text).toContain("1.050,00");
    expect(text).toContain("1.260 €");
    // #3523: Nur die Pauschale gebucht — der Kasten nennt sie und sagt, dass tatsächliche Aufwendungen nicht angesetzt werden
    expect(text.replace(/\s+/g, " ")).toContain(
      "Gewählte Abzugsmethode für 2026: Jahrespauschale nach § 4 Abs. 5 Satz 1 Nr. 6b EStG; tatsächliche Aufwendungen werden nicht angesetzt.",
    );
    // Nachgerechnet steht auf dem Blatt nichts: Der Betrag für neun Monate (9 × 105,00 € = 945,00 €) kommt nicht vor
    expect(text).not.toContain("945,00");
  });

  it("druckt den Pauschalenblock nur, wenn eine Pauschale gebucht ist", async () => {
    // Ohne Fläche steht alles im Abschnitt „Jahr“ — der einzige Weg, auf dem der Titel ohne Zeitraum entsteht
    const ohne = arbeitszimmerAufstellung({ jahr: 2026, kosten: [zeile({ flaeche: null })], pauschale: null });
    expect(arbeitszimmerAufstellungPdfData(ohne, "Testfirma", "2026-12-31").pauschale).toBeNull();
    const pdf = buildArbeitszimmerAufstellungPdf(ohne, "Testfirma", "2026-12-31");
    const text = pdfText(pdf);
    expect(text).toContain("Zeitraum Jahr");
    expect(text).not.toContain("Jahrespauschale statt tatsächlicher Kosten");
  });

  // #3528: Die Hinweise bleiben samt Fußnote zusammen, damit kein Rest allein auf einer fast leeren letzten Seite steht
  it("hält die Hinweise samt Fußnote auf der letzten Seite zusammen, statt sie über zwei Seiten zu verteilen", async () => {
    const a = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: Array.from({ length: 30 }, (_, k) =>
        zeile({
          beleg: `MB-${k + 1}`,
          datum: `2026-${String((k % 12) + 1).padStart(2, "0")}-10`,
          bezeichnung: `Miete und Nebenkosten für das Arbeitszimmer ${k + 1}`,
        }),
      ),
      pauschale: null,
    });
    const pdf = buildArbeitszimmerAufstellungPdf(a, "Testfirma", "2026-12-31");
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    const seiten = pdfText(pdf)
      .split("\f")
      .filter((s) => s.trim() !== "");
    expect(seiten).toHaveLength(doc.getPageCount());
    // Die ganze Hinweisliste und die Fußnote stehen auf der letzten Seite; keine Seite davor trägt einen Teil
    const letzte = seiten.at(-1)!.replace(/\s+/g, " ");
    expect(letzte).toContain("Hinweise");
    expect(letzte).toContain("führt der Steuerpflichtige selbst; die Aufwendungen für das Arbeitszimmer sind einzeln und getrennt");
    expect(letzte).toContain("§ 4 Abs. 7 Satz 1 EStG");
    expect(letzte).toContain("Erstellt mit Haben.");
    for (const seite of seiten.slice(0, -1)) {
      expect(seite).not.toContain("Hinweise");
      expect(seite).not.toContain("Welche Monate das Zimmer Mittelpunkt");
    }
  });

  // #3528: Zu viele oder zu lange Hinweise dürfen umbrechen, statt dass der unteilbare Block Inhalt über den Seitenrand schiebt
  it("bricht eine sehr lange Hinweisliste um, statt Inhalt zu verlieren", () => {
    const a = arbeitszimmerAufstellung({ jahr: 2026, kosten: [zeile()], pauschale: null });
    a.hinweise.push(
      ...Array.from(
        { length: 40 },
        (_, i) => `Zusatzhinweis ${i + 1}: ${"Eine lange Erläuterung, die den Block über eine Seite hinaus wachsen lässt. ".repeat(2)}`,
      ),
    );
    const d = arbeitszimmerAufstellungPdfData(a, "Testfirma", "2026-12-31");
    expect(d.hinweiseZusammen).toBe(false);
    const pdf = buildArbeitszimmerAufstellungPdf(a, "Testfirma", "2026-12-31");
    const flach = pdfText(pdf).replace(/\s+/g, " ");
    // Alle 40 Hinweise landen im PDF, nicht nur Stichproben (Review-Befund zur Aussage „alle 40 landen im PDF“)
    for (let i = 1; i <= 40; i++) expect(flach).toContain(`Zusatzhinweis ${i}:`);
    expect(flach).toContain("Erstellt mit Haben.");
  });

  it("setzt Texte ohne Typst-Quellcode auszuführen", async () => {
    const d = arbeitszimmerAufstellung({
      jahr: 2026,
      kosten: [zeile({ bezeichnung: `#panic("kein Code") ${"Muster ".repeat(30)}`, beleg: `"] #panic("x")` })],
      pauschale: null,
    });
    const pdf = buildArbeitszimmerAufstellungPdf(d, 'Firma "mit" #Zeichen', "2026-12-31");
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    expect(pdfText(pdf)).toContain("kein Code");
  });

  // Ohne Rechnungsnummer steht der Dateiname in der Beleg-Spalte (#3485); Dateinamen haben oft keine Leerstelle
  it.each(["Mietvertrag_Musterstrasse_12_2024.pdf", "Mietvertrag-Musterstrasse-12-2024.pdf"])(
    "bricht den langen Dateinamen %s in der Beleg-Spalte um, statt in die Bezeichnung zu laufen",
    (datei) => {
      const a = arbeitszimmerAufstellung({ jahr: 2026, kosten: [zeile({ beleg: datei, flaeche: null })], pauschale: null });
      const woerter = pdfWoerter(buildArbeitszimmerAufstellungPdf(a, "Testfirma", "2026-12-31"));
      const beleg = woerter.find((w) => w.text === "Beleg")!;
      const bezeichnung = woerter.find((w) => w.text === "Bezeichnung")!;
      const summe = woerter.find((w) => w.text === "Summe")!;
      // Alles, was in der Beleg-Spalte beginnt, endet vor der Bezeichnung; zusammen ist es der ganze Dateiname,
      // ohne unsichtbare Zeichen im Text, damit die Suche im PDF ihn findet
      const spalte = woerter.filter(
        (w) => w.y > beleg.y && w.y < summe.y && w.xMin >= beleg.xMin - 1 && w.xMin < bezeichnung.xMin - 1 && !/^\d{2}\.\d{2}\.\d{4}$/.test(w.text),
      );
      expect(spalte.map((w) => w.text).join("")).toBe(datei);
      for (const w of spalte) expect(w.xMax, w.text).toBeLessThan(bezeichnung.xMin);
      // Umgebrochen wird zuerst hinter Punkt, Bindestrich, @ und /, die Endung bleibt ganz
      expect(spalte.at(-1)!.text).toMatch(/(^|\.)pdf$/);
    },
  );
});
