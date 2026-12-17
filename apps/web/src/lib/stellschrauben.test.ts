import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { THEMES } from "./theme.ts";

/**
 * Stellschrauben für Betreiber (#3241): Hintergrund, Schatten der Karten, Glas schwebender Flächen, Fokus und Textauswahl. Jede ist
 * optional, ihre Vorgabe ist der Wert von vorher, sodass sich ohne `betreiber.css` nichts ändert
 * (docs/installation-instanzen.md › Farben und Rundungen). Ob die Werte im Browser greifen, prüft e2e/design-variablen.spec.ts.
 */

const ohneKommentare = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]+/gm, "");
const css = ohneKommentare(readFileSync(new URL("../styles.css", import.meta.url), "utf8"));
const ebene = ohneKommentare(
  [...readFileSync(new URL("../styles.css", import.meta.url), "utf8").matchAll(/^@layer tokens \{(\n[\s\S]*?\n)\}/gm)].map((m) => m[1]).join(""),
);

/** Die Deklarationen des ersten Blocks mit genau diesem Selektor am Zeilenanfang */
function block(selektor: string, quelle = css): Record<string, string> {
  const start = quelle.indexOf(`\n${selektor} {`);
  if (start < 0) throw new Error(`${selektor} fehlt`);
  const offen = quelle.indexOf("{", start) + 1;
  const text = quelle.slice(offen, quelle.indexOf("}", offen));
  return Object.fromEntries([...text.matchAll(/([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

/** Alle Stylesheets der App, ohne Kommentare */
function stylesheets(): [string, string][] {
  const ordner = new URL("../", import.meta.url);
  const dateien = readdirSync(ordner, { recursive: true, encoding: "utf8" }).filter((datei) => datei.endsWith(".css") && !datei.includes("node_modules"));
  return dateien.map((datei) => [datei, ohneKommentare(readFileSync(new URL(datei.replaceAll("\\", "/"), ordner), "utf8"))]);
}

/** Innerste Regeln eines Stylesheets als Selektor und Deklarationen, auch in @media */
const regeln = (text: string) => [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selektor: m[1]!.trim(), deklarationen: m[2]! }));

describe("Stellschrauben für Betreiber", () => {
  it("haben in @layer tokens die Vorgaben von vorher", () => {
    const vorgaben = block(":root", ebene);
    expect(vorgaben["--ground-image"]).toBe("none");
    expect(vorgaben["--card-shadow"]).toBe("var(--shadow-xs)");
    expect(vorgaben["--surface-blur"]).toBe("none");
    expect(vorgaben["--focus"]).toBe("var(--accent)");
    // Ohne Angabe zeichnet der Browser die Auswahl selbst (revert im Fallback von ::selection)
    expect(vorgaben["--selection"]).toBeUndefined();
    // Nur unter :root, damit --focus und --card-shadow jedem Modus und jedem Theme folgen
    for (const selektor of THEMES.flatMap(({ id }) => [`[data-theme="${id}"]`, `[data-theme="${id}"][data-mode="dark"]`]).concat('[data-mode="dark"]'))
      for (const name of ["--ground-image", "--card-shadow", "--surface-blur", "--focus"])
        expect(ebene.includes(`\n${selektor} {`) ? block(selektor, ebene)[name] : undefined, `${name} in ${selektor}`).toBeUndefined();
  });

  // Als Ebenen der Kurzschrift, damit ein Betreiber Lage, Größe und `fixed` je Ebene mitgeben kann; die Farbe bleibt --ground
  it("legen ein Bild über die Farbe des Grunds", () => {
    expect(block("body").background).toBe("var(--ground-image) var(--ground)");
  });

  // Klebende Leisten verdecken den Grund beim Rollen; in reiner Farbe stünden sie als Streifen über dem Bild. Mit `fixed`
  // liegt das Bild in ihnen genau wie im body
  it("zeigen das Bild auch in den klebenden Leisten", () => {
    const bank = ohneKommentare(readFileSync(new URL("../styles/bank.css", import.meta.url), "utf8"));
    const hintergrund = (text: string, selektor: string) =>
      regeln(text)
        .filter((regel) => regel.selektor === selektor)
        .flatMap((regel) => [...regel.deklarationen.matchAll(/(?:^|[;\s])background:\s*([^;]+);/g)].map((m) => m[1]!.trim()));
    expect([...hintergrund(css, ".page-head"), ...hintergrund(css, ".action-bar"), ...hintergrund(bank, ".konten-klein")]).toEqual(
      Array(3).fill("var(--ground-image) var(--ground)"),
    );
  });

  // Glas nur über der Seite: Eine Karte mit backdrop-filter wäre ein eigener Stapelkontext, die nächste Karte verdeckte
  // dann Menüs, die über ihren Rand ragen (Monatsauswahl, Split-Menü, Erklärung)
  it("geben Karten den Schatten, schwebenden Flächen das Glas", () => {
    expect(block(".card")["box-shadow"]).toBe("var(--card-shadow)");
    const glas = regeln(css).filter((regel) => regel.deklarationen.includes("backdrop-filter"));
    expect(glas.map((regel) => regel.deklarationen.trim())).toEqual(["backdrop-filter: var(--surface-blur);"]);
    expect(glas[0]!.selektor).toBe(
      ":is(.combobox-popup, .split-menu, .month-picker-popup, .erklaerung-text, .option-sheet, .position-blatt, .confirm-dialog, .form-dialog, .muster-dialog, .cmd-dialog)",
    );
  });

  it("färben die Textauswahl nur mit gesetzter --selection", () => {
    expect(block("::selection")).toEqual({ "background-color": "var(--selection, revert)" });
  });

  it("zeigen Fokusring und aktiven Reiter in --focus", () => {
    expect(block(":focus-visible").outline).toBe("2px solid var(--focus)");
    expect(block(".tab.active")["border-bottom-color"]).toBe("var(--focus)");
    expect(block(".option-list-keyboard .combobox-option.active").outline).toBe("2px solid var(--focus)");
    const mitAkzent = stylesheets().flatMap(([datei, text]) =>
      regeln(text)
        .filter((regel) => /:focus/.test(regel.selektor) && regel.deklarationen.includes("var(--accent)"))
        .map((regel) => `${datei}: ${regel.selektor}`),
    );
    expect(mitAkzent).toEqual([]);
    expect(css).toMatch(/--pdf-viewer-focus: var\(--focus\);/);
  });
});
