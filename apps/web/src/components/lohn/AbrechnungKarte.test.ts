import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { type Abrechnung, AbrechnungKarte } from "./AbrechnungKarte.tsx";

// Die Server-Funktionen brauchen die Umgebung der App; geprüft wird hier nur das Markup des Entwurfs
vi.mock("../../server/functions/lohn.ts", () => ({
  entwurfLoeschenFn: {},
  entwurfNeuBerechnenFn: {},
  festschreibenFn: {},
  nachbuchenFn: {},
  stornierenFn: {},
}));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ invalidate: async () => {} }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => async () => ({}) }));

const entwurf = {
  id: "p1",
  stufe: "A",
  zahltag: "2026-11-30",
  brutto: 300000,
  bestandteile: [],
  lohnsteuer: 0,
  soli: 0,
  kirchensteuer: 0,
  svArbeitnehmer: 0,
  netto: 300000,
  auszahlung: 300000,
  svArbeitgeber: 0,
  hinweise: [],
  fehlend: [],
  veraltet: false,
  gegenpruefen: false,
  lockedAt: null,
  storno: null,
  gebucht: false,
} as unknown as Abrechnung;

describe("Entwurf einer Lohnabrechnung (#2108)", () => {
  it("zeigt C-Entwürfe nur noch mit Beträgen und PDF", () => {
    const p: Abrechnung = { ...entwurf, stufe: "C", gegenpruefen: true, hinweise: ["Entwurf, gegenprüfen"] };
    const html = renderToStaticMarkup(createElement(AbrechnungKarte, { p, nummer: 1, name: "Erika Muster" }));
    expect(html).toContain("nur lesbar");
    expect(html).toContain("Entwurf ansehen (PDF)");
    expect(html).toContain("Auszahlung");
    expect(html).not.toMatch(/gegenprüfen|Festschreiben|Neu berechnen|Entwurf löschen|Stornieren/);
  });

  it("hängt den Hinweis zum leeren Entgelt per aria-describedby an das Feld", () => {
    const html = renderToStaticMarkup(createElement(AbrechnungKarte, { p: entwurf, nummer: 1, name: "Erika Muster" }));
    const feld = /<label[^>]*for="([^"]+)"[^>]*>Entgelt dieses Monats<\/label>/.exec(html);
    expect(feld).not.toBeNull();
    const beschreibung = new RegExp(`<input[^>]*id="${feld![1]}"[^>]*>`).exec(html)?.[0].match(/aria-describedby="([^"]+)"/)?.[1] ?? "";
    const texte = beschreibung
      .split(" ")
      .map((id) => new RegExp(`id="${id}"[^>]*>([^<]*)<`).exec(html)?.[1]?.trim())
      .filter(Boolean);
    expect(texte).toContain("Leer lassen für das Monatsgehalt");
    expect(html).not.toContain("(leer: Monatsgehalt)");
  });
});

describe("Abrechnung mit Dienstwagen (#2293)", () => {
  const bezug = { laufend: true, steuerpflichtig: true, pauschalBesteuert: false, svPflichtig: false, gesamtbrutto: true };
  const mit = {
    ...entwurf,
    brutto: 6609_00,
    lohnsteuer: 1500_00,
    netto: 5109_00,
    auszahlung: 4500_00,
    bestandteile: [
      { ...bezug, bezeichnung: "Geschäftsführergehalt", betrag: 6000_00 },
      { ...bezug, bezeichnung: "Dienstwagen, private Nutzung (1 %)", betrag: 420_00, sachbezug: "kfz" },
      { ...bezug, bezeichnung: "Dienstwagen, Fahrten zur ersten Tätigkeitsstätte (0,03 % je km, 15 km)", betrag: 189_00, sachbezug: "kfz" },
    ],
  } as unknown as Abrechnung;
  const karte = (p: Abrechnung) => renderToStaticMarkup(createElement(AbrechnungKarte, { p, nummer: 1, name: "Erika Muster" }));
  const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\u00a0/g, " ");

  it("zieht den Sachbezug zwischen Netto und Auszahlung ab, damit die Beträge aufgehen", () => {
    const zeilen = text(/<table.*?<\/table>/s.exec(karte(mit))![0]);
    expect(zeilen).toMatch(/Netto\|+5\.109,00 €\|+Sachbezug Dienstwagen \(im Brutto enthalten, nicht ausgezahlt\)\|+-609,00 €\|+Auszahlung\|+4\.500,00 €/);
  });

  it("schlägt als Entgelt des Monats den Barlohn vor, nicht das Brutto samt Sachbezug", () => {
    const html = karte(mit);
    expect(html.replace(/\u00a0/g, " ")).toContain('placeholder="6.000,00 €"');
    expect(html).toContain("Leer lassen für das Monatsgehalt. Den Sachbezug Dienstwagen rechnet Haben hinzu.");
  });

  it("ohne Dienstwagen bleibt die Karte wie bisher", () => {
    const html = karte(entwurf);
    expect(html).not.toContain("Sachbezug");
    expect(html.replace(/\u00a0/g, " ")).toContain('placeholder="3.000,00 €"');
  });
});
