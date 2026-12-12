import { formatCurrency } from "@haben/core";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { positionenBreite, Summen } from "./InvoiceEditorLines.tsx";

describe("Positionskarte im Belegeditor (#2611)", () => {
  it("ordnet die Breitenstufen an den Grenzen 520, 720 und 908 px exakt zu", () => {
    expect(positionenBreite(375)).toBe("handy");
    expect(positionenBreite(520)).toBe("handy");
    expect(positionenBreite(521)).toBe("schmal");
    // Mittel braucht die Zahlenreihe plus Innenabstand, Einzug einer Alternative, Rahmen einer Gruppe und größere Knöpfe
    // bei Touch: darunter ragten die Knöpfe heraus. Griff und Nummer stehen in der Linie über der Position (#355)
    expect(positionenBreite(720)).toBe("schmal");
    expect(positionenBreite(721)).toBe("mittel");
    expect(positionenBreite(907)).toBe("mittel");
    // Ab 908 px steht die Position in einer Reihe, die Bezeichnung so noch 172 px breit; mit der Spalte für § 35a EStG erst ab 1148 px
    expect(positionenBreite(908)).toBe("breit");
    expect(positionenBreite(1147, 1148)).toBe("mittel");
    expect(positionenBreite(1148, 1148)).toBe("breit");
    expect(positionenBreite(1400)).toBe("breit");
  });

  it("nutzt keinen CSS-Size-Container auf der Positionskarte (Chromium-159-Regression #2611)", () => {
    const css = readFileSync(resolve(import.meta.dirname, "../styles.css"), "utf8");
    expect(css).not.toMatch(/positionen-beleg\s*\/\s*inline-size/);
    expect(css).not.toMatch(/@container\s+positionen-beleg\b/);
  });
});

describe("Karten im Editor für Rechnung und Angebot (#2991)", () => {
  it("nutzen keinen CSS-Size-Container, auch nicht in den Bauteilen, die sie direkt einbinden: Chromium 159 ließ Felder darin weg", () => {
    const imEditor = klassenImEditor();
    expect(imEditor).toContain("editor-kopf-grid");
    expect(imEditor).toContain("positionen-beleg-rahmen");
    expect(imEditor).toContain("line-row");
    const verboten = [...klassenMitSizeContainer()].filter((klasse) => imEditor.has(klasse) && !AUSNAHMEN.has(klasse));
    expect(verboten).toEqual([]);
  });
});

/** Size-Container in Bauteilen des Editors, die (noch) bleiben dürfen, mit Grund */
const AUSNAHMEN = new Map([
  ["delivery-address", "Lieferanschrift, in DESIGN.md unter „Bekannte Abweichungen“"],
  ["preview-layout-file", "Karte mit dem Beleg im Eingangsbeleg, in DESIGN.md unter „Bekannte Abweichungen“"],
  ["preview-pane", "Size-Container nur unter .preview-layout-file"],
]);

/** Klassen, die die Karten des Editors (InvoiceEditor*.tsx) und die Bauteile, die sie direkt einbinden, in `className` setzen */
function klassenImEditor(): Set<string> {
  const editor = readdirSync(import.meta.dirname).filter((name) => /^InvoiceEditor\w*\.tsx$/.test(name));
  const dateien = new Set(editor);
  for (const datei of editor) {
    const quelle = readFileSync(resolve(import.meta.dirname, datei), "utf8");
    for (const [, bauteil] of quelle.matchAll(/^import (?!type )[^;]*? from "\.\/(\w+\.tsx)";$/gm)) dateien.add(bauteil!);
  }
  const klassen = new Set<string>();
  for (const datei of dateien) {
    const quelle = readFileSync(resolve(import.meta.dirname, datei), "utf8");
    for (const [, text, ausdruck] of quelle.matchAll(/className=(?:"([^"]*)"|\{([^}]*)\})/g)) {
      for (const [wort] of (text ?? ausdruck ?? "").matchAll(/[a-z][a-z0-9-]+/g)) klassen.add(wort);
    }
  }
  return klassen;
}

/** Klassen aus den Selektoren der Regeln in styles.css und styles/*.css, die ein Element zum Size-Container machen (`container-type`, `container: … / …`) */
function klassenMitSizeContainer(): Set<string> {
  const ordner = resolve(import.meta.dirname, "../styles");
  const dateien = [
    resolve(import.meta.dirname, "../styles.css"),
    ...readdirSync(ordner)
      .filter((n) => n.endsWith(".css"))
      .map((n) => resolve(ordner, n)),
  ];
  const klassen = new Set<string>();
  for (const datei of dateien) {
    const css = readFileSync(datei, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, selektor, deklarationen] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/container-type\s*:\s*(inline-)?size\b|(^|[;\s])container\s*:[^;]*\/\s*(inline-)?size\b/.test(deklarationen ?? "")) continue;
      for (const [, klasse] of (selektor ?? "").matchAll(/\.([\w-]+)/g)) klassen.add(klasse!);
    }
  }
  return klassen;
}

describe("Summen im Belegeditor (#355, #2063)", () => {
  const text = (props: Parameters<typeof Summen>[0]) =>
    renderToStaticMarkup(createElement(Summen, props))
      .replace(/<[^>]+>/g, " ")
      .replace(/\u00a0/g, " ");

  it("nennt die Währung eines Angebots in Fremdwährung und optional den Hinweis auf Wahlpositionen", () => {
    const chf = text({
      geld: (cents) => formatCurrency(cents, "CHF"),
      netto: 480_000,
      brutto: 480_000,
      steuern: null,
      name: "Angebotssumme",
      hinweis: null,
      rabatt: null,
    });
    expect(chf).toContain("Angebotssumme");
    expect(chf).toContain("4.800,00 CHF");
    expect(chf).not.toContain("zählen nicht mit");

    const mitHinweis = text({
      geld: (cents) => formatCurrency(cents, "CHF"),
      netto: 100_000,
      brutto: 119_000,
      steuern: [{ rate: 1900, base: 100_000, tax: 19_000 }],
      name: "Angebotssumme",
      hinweis: "Optionale Positionen und Alternativen zählen nicht mit",
      rabatt: null,
    });
    expect(mitHinweis).toContain("1.000,00 CHF");
    expect(mitHinweis).toContain("190,00 CHF");
    expect(mitHinweis).toContain("1.190,00 CHF");
    expect(mitHinweis).toContain("Optionale Positionen und Alternativen zählen nicht mit");
  });
});
