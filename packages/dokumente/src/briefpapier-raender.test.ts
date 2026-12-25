import {
  DEFAULT_OPTIONS,
  EINGEBAUTE_LAYOUTS,
  layoutVarianten,
  type LetterheadOptions,
  orderRateAmounts,
  planSchedule,
  steuerbescheinigung,
  ausschuettungAnteil,
} from "@haben/core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { dunningPdfData } from "./dunning.ts";
import type { Language } from "./i18n.ts";
import { BEISPIEL_PNG, musterMahnung, musterRechnung } from "./layout-beispiele.ts";
import { confirmationPdfData, deliveryNotePdfData } from "./order.ts";
import { pdfData, renderJob, templateInputs } from "./pdf.ts";
import { quotePdfData } from "./quote.ts";
import { createRenderClient } from "./render-client.ts";
import { discountLines, gmbhSeller, sampleBuyer, sampleDocument } from "./samples.ts";
import { buildSteuerbescheinigungPdf } from "./steuerbescheinigung.ts";
import type { Letterhead } from "./types.ts";

/*
 * Eigene Ränder neben dem Briefpapier (#665): Neben dem Rand steht nichts, weder Schrift noch Logo, Linie oder GiroCode.
 * Gemessen am gerasterten Blatt (2 Punkte je mm) und an der Lage der Wörter (pdftotext -bbox).
 */

const client = createRenderClient({ timeoutMs: 20_000 });
afterAll(() => client.close());

/** Linien und Flächen mancher Layouts ragen so weit in den Rand, der Text nicht (docs/beleggestaltung.md) */
const UEBERSTAND = 4;
const PUNKTE_JE_MM = 2;
const PT_JE_MM = 72 / 25.4;

let vorhanden = true;
try {
  execFileSync("pdftotext", ["-v"], { stdio: "ignore" });
} catch {
  vorhanden = false;
}

function imOrdner<T>(pdf: Uint8Array, lesen: (dir: string, datei: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "haben-raender-"));
  try {
    const datei = join(dir, "beleg.pdf");
    writeFileSync(datei, pdf);
    return lesen(dir, datei);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

type Punkt = { seite: number; x: number; y: number };

/** Bedruckte Stellen in mm, Seite für Seite */
function bedruckt(pdf: Uint8Array): Punkt[] {
  return imOrdner(pdf, (dir, datei) => {
    execFileSync("pdftoppm", ["-r", String(25.4 * PUNKTE_JE_MM), "-gray", datei, join(dir, "seite")]);
    const seiten = readdirSync(dir).filter((name) => name.endsWith(".pgm"));
    return seiten.sort().flatMap((name, index) => {
      const bild = readFileSync(join(dir, name));
      const kopf = /^P5\s+(\d+)\s+(\d+)\s+\d+\s/.exec(bild.subarray(0, 40).toString("latin1"))!;
      const breite = Number(kopf[1]);
      const punkte: Punkt[] = [];
      bild.subarray(kopf[0].length).forEach((wert, i) => {
        if (wert < 250) punkte.push({ seite: index + 1, x: (i % breite) / PUNKTE_JE_MM, y: Math.floor(i / breite) / PUNKTE_JE_MM });
      });
      return punkte;
    });
  });
}

type Wort = { wort: string; links: number; rechts: number; oben: number };

/** Wörter der ersten Seite mit ihrer Lage in mm */
const woerter = (pdf: Uint8Array): Wort[] =>
  imOrdner(pdf, (_dir, datei) => {
    const html = execFileSync("pdftotext", ["-bbox", "-f", "1", "-l", "1", datei, "-"], { encoding: "utf8" });
    return [...html.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="[\d.]+">([^<]*)<\/word>/g)].map((m) => ({
      wort: m[4]!,
      links: Number(m[1]) / PT_JE_MM,
      rechts: Number(m[3]) / PT_JE_MM,
      oben: Number(m[2]) / PT_JE_MM,
    }));
  });

/** Briefkopf mit Briefpapier, breitem Logo und den Rändern; ohne Falzmarken, die am Blattrand stehen müssen */
const briefkopf = (options: Partial<LetterheadOptions>, layout?: Letterhead["layout"]): Letterhead => ({
  options: { ...DEFAULT_OPTIONS, foldMarks: false, ...options },
  backgroundPdf: new Uint8Array([1]),
  logo: { data: BEISPIEL_PNG, format: "png" },
  accent: "#1F6F5C",
  ...(layout ? { layout } : {}),
});

/** Voller Beleg: Rabatte, Artikelnummern, langer Text, hoher Betrag, GiroCode, Pflichtangaben der GmbH und zwei Seiten */
function volleRechnung(lh: Letterhead, language: Language = "de") {
  const positionen = Array.from({ length: 4 }, () => discountLines).flat();
  const doc = sampleDocument({ lines: [...positionen, { ...discountLines[0]!, unitPrice: 1_234_567 }], discount: { kind: "prozent", value: 500 } });
  const lines = doc.lines.map((line, i) => ({
    ...line,
    itemNumber: `ART-2026-${i}`,
    detail: "Anbindung der Warenwirtschaft an den Onlineshop einschließlich Dokumentation:\n- Entwurf\n- Abnahme",
  }));
  const data = pdfData({ ...doc, ...lh, lines, language, seller: gmbhSeller });
  const referenz = [
    { group: "referenz" as const, label: "Ihre Bestellung", value: "PO-2026-551-BESTELLUNG" },
    { group: "referenz" as const, label: "Leitweg-ID", value: "04011000-1234512345-06" },
  ];
  return { ...data, meta: [...data.meta, ...referenz] };
}

const varianten = EINGEBAUTE_LAYOUTS.flatMap((layout) => layoutVarianten(layout).map((optionen) => ({ id: layout.id, optionen })));
const mitRandspalte = varianten.filter(({ optionen }) => optionen.fuss === "rechts");
const ohneRandspalte = varianten.filter(({ optionen }) => optionen.fuss !== "rechts");

const setzen = (art: "beleg" | "mahnung", data: object, lh: Letterhead) => client.renderPdf(renderJob(art, data, lh), "2026-10-02");
const rechtsVon = (punkte: Punkt[], mm: number) => punkte.filter((p) => p.x > mm);
/** Im Anschriftfeld (DIN 5008 Form B, 45 bis 90 mm) steht die Anschrift weiter links, damit sie im Fenster bleibt */
const linksVon = (punkte: Punkt[], mm: number) => punkte.filter((p) => p.x < mm && !(p.seite === 1 && p.y >= 45 && p.y <= 90));

describe.skipIf(!vorhanden)("Eigene Ränder neben dem Briefpapier in den eingebauten Layouts", () => {
  it.each(ohneRandspalte.map((layout) => [`${layout.id} ${JSON.stringify(layout.optionen)}`, layout] as const))("%s", async (_name, layout) => {
    for (const art of ["beleg", "mahnung"] as const) {
      const daten = (lh: Letterhead) => (art === "beleg" ? volleRechnung(lh) : dunningPdfData(musterMahnung(lh, gmbhSeller)));

      const rechts = briefkopf({ backgroundMarginRight: 55 }, layout);
      const punkte = bedruckt(await setzen(art, daten(rechts), rechts));
      expect(punkte.length, "das Blatt ist bedruckt").toBeGreaterThan(1000);
      expect(rechtsVon(punkte, 210 - 55 + UEBERSTAND), `${art}, Rand rechts`).toEqual([]);

      const links = briefkopf({ backgroundMarginLeft: 65 }, layout);
      const pdf = await setzen(art, daten(links), links);
      expect(linksVon(bedruckt(pdf), 65 - UEBERSTAND), `${art}, Rand links`).toEqual([]);
      const anschrift = woerter(pdf).find((w) => w.wort === "Beispiel" && w.oben > 60 && w.oben < 90)!;
      expect(anschrift.links, `${art}, Anschrift im Fenster`).toBeCloseTo(25, 0);
    }
  });

  it("die Layouts mit Randspalte behalten ihren Satzspiegel", () => {
    expect(mitRandspalte.map((l) => l.id)).toEqual(expect.arrayContaining(["elegant", "atelier"]));
    for (const layout of mitRandspalte) {
      const { look } = templateInputs({}, briefkopf({ backgroundMarginRight: 55 }, layout)) as { look: object };
      expect(look).not.toHaveProperty("marginRight");
    }
  });
});

describe("Eigene Ränder in den Daten der Vorlage", () => {
  const look = (lh: Letterhead) => (templateInputs({}, lh) as { look: Record<string, unknown> }).look;

  it("nennt beide Ränder, sobald einer gesetzt ist, der andere bleibt wie im Layout", () => {
    expect(look(briefkopf({ backgroundMarginRight: 55 }))).toMatchObject({ marginLeft: 25, marginRight: 55 });
    expect(look(briefkopf({ backgroundMarginLeft: 60 }))).toMatchObject({ marginLeft: 60, marginRight: 20 });
  });

  it("fehlen ohne eigene Ränder, ohne Briefpapier und bei Unzulässigem, das Blatt bleibt dann wie bisher", () => {
    const { backgroundPdf: _papier, ...ohnePapier } = briefkopf({ backgroundMarginRight: 55 });
    for (const lh of [briefkopf({}), ohnePapier, briefkopf({ backgroundMarginRight: 5 }), briefkopf({ backgroundMarginLeft: 60, backgroundMarginRight: 60 })]) {
      expect(look(lh)).not.toHaveProperty("marginLeft");
      expect(look(lh)).not.toHaveProperty("marginRight");
    }
  });

  it("gelten auch neben einem Bild und für ein eigenes Layout", () => {
    const { backgroundPdf: _papier, ...bild } = briefkopf({ backgroundMarginRight: 55 });
    expect(look({ ...bild, background: { data: BEISPIEL_PNG, format: "png" } })).toMatchObject({ marginRight: 55 });
  });
});

describe.skipIf(!vorhanden)("Eigene Ränder je Belegart", () => {
  const lh = briefkopf({ backgroundMarginRight: 55 });
  const muster = musterRechnung(lh, gmbhSeller);
  const bestellung = {
    ...muster,
    validUntil: "2026-11-30",
    paymentPlan: planSchedule(
      [{ label: "Anzahlung bei Auftragserteilung", share: { kind: "rest" }, due: "Bei Auftrag" }],
      orderRateAmounts(muster.totals, "netto"),
      "netto",
    ),
  };
  const lieferschein = {
    reference: { kind: "rechnung" as const, number: "2026-034", issueDate: "2026-10-02" },
    deliveryDate: "2026-10-01",
    date: "2026-10-01",
    seller: gmbhSeller,
    buyer: sampleBuyer,
    lines: muster.lines,
    note: "Ware geprüft",
    ...lh,
  };
  it.each<[string, object]>([
    ["Rechnung auf Englisch", volleRechnung(lh, "en")],
    ["Angebot mit Zahlungsplan", quotePdfData(bestellung)],
    ["Auftragsbestätigung", confirmationPdfData(bestellung, "2026-10-05")],
    ["Lieferschein", deliveryNotePdfData(lieferschein)],
    ["Stornorechnung", pdfData({ ...sampleDocument({ kind: "storno" }), ...lh })],
  ])("%s", async (_name, data) => {
    expect(rechtsVon(bedruckt(await setzen("beleg", data, lh)), 210 - 55 + UEBERSTAND)).toEqual([]);
  });

  it("Steuerbescheinigung", () => {
    const r = steuerbescheinigung({
      aussteller: { name: "Nordlicht Software GmbH", strasse: "Hafenallee 3", plz: "28217", ort: "Bremen", steuernummer: "60/145/12345" },
      glaeubiger: { name: "Erika Muster", strasse: "Lindenweg 1", plzOrt: "28195 Bremen", idnr: "86095742719", religionsgemeinschaft: "römisch-katholisch" },
      anteil: { ...ausschuettungAnteil({ brutto: 1_000_000, ausEinlagekonto: 200_000, kirchensteuer: 9 }), religionsschluessel: "026300" },
      beschluss: { datum: "2026-04-28", geschaeftsjahr: 2025 },
      zahlungstag: "2026-05-05",
      ausstellungstag: "2026-05-06",
    });
    if (!r.ok) throw new Error(r.fehlend.join(" "));
    const { bescheinigung } = r;
    const setze = (options: Partial<LetterheadOptions>) => {
      const { backgroundPdf: _papier, ...kopf } = briefkopf(options);
      return bedruckt(buildSteuerbescheinigungPdf({ bescheinigung, ...kopf, background: { data: BEISPIEL_PNG, format: "png" } }));
    };
    for (const rand of [35, 55]) expect(rechtsVon(setze({ backgroundMarginRight: rand }), 210 - rand + 1), `${rand} mm rechts`).toEqual([]);
    // Falz- und Lochmarken stehen hier immer am Blattrand
    const ohneMarken = setze({ backgroundMarginLeft: 65 }).filter((p) => p.x > 10);
    expect(linksVon(ohneMarken, 65 - 1)).toEqual([]);
  });
});

describe.skipIf(!vorhanden)("Kerndaten neben oder unter der Anschrift", () => {
  const lage = async (rand: number, layout?: Letterhead["layout"]) => {
    const lh = briefkopf({ backgroundMarginRight: rand }, layout);
    const liste = woerter(await setzen("beleg", pdfData({ ...sampleDocument(), ...lh }), lh));
    return liste.find((w) => w.wort === "Rechnungsnummer")!;
  };

  it.each([
    ["Klar", undefined],
    ["Klar klassisch", { id: "klar", optionen: { fassung: "klassisch" } }],
    ["Strukturiert mit Gitter", { id: "strukturiert", optionen: { infoblock: "gitter" } }],
  ] as const)("%s: bis 35 mm daneben, mit breiterem Rand darunter", async (_name, layout) => {
    const daneben = await lage(35, layout);
    expect(daneben.oben).toBeLessThan(65);
    expect(daneben.links).toBeGreaterThanOrEqual(110);
    const darunter = await lage(55, layout);
    expect(darunter.oben).toBeGreaterThan(90);
    expect(darunter.links).toBeLessThan(35);
  });
});
