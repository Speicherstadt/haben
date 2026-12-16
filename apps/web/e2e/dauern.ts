/**
 * Wächter über die Dauer der E2E-Projekte in der CI. Ein CI-Teil ist nie kürzer als sein längstes Projekt: Die
 * Durchläufe laufen seriell auf einem Worker (`test.describe.configure({ mode: "serial" })`), mehr Worker oder Teile
 * helfen dort nicht. Wächst ein Projekt über seine Grenze, wird der Lauf rot (e2e/dauer-reporter.ts), bevor der Teil
 * über sein Budget von 5 Minuten wächst. Abhilfe: einen Abschnitt abspalten, der vom Abzug beginnt (ABZUG_AUS in
 * e2e/durchlaeufe.ts), oder bei „mit-daten“ eine Datei in eine kürzere Gruppe legen (playwright.config.ts).
 */

/** Grenze in Sekunden für jedes Projekt ohne eigenen Eintrag: 5 Minuten Budget des Teils abzüglich Serverstart */
export const DAUER_GRENZE = 240;

/**
 * Projekte, die heute schon länger brauchen: höchster Wert aus zehn CI-Läufen im Dezember 2026 plus 15 % Streuung der
 * Runner. Ein Eintrag wird nur kleiner oder fällt weg, sobald das Projekt aufgeteilt ist; neue Einträge sind keine
 * Abhilfe (docs/entwicklung.md, Ende-zu-Ende-Tests).
 */
export const DAUER_AUSNAHMEN: Readonly<Record<string, number>> = {
  "belege-steuern-belege": 590,
  "rechnungen-angebote": 540,
  "belege-steuern-bank": 520,
  gmbh: 430,
  "mit-daten-2": 420,
  "mit-daten-3": 410,
  ablauf: 380,
  "rechnungen-kontakte": 360,
  "belege-steuern-erklaerungen": 340,
  "belege-steuern-einstellungen": 330,
  "rechnungen-artikel": 320,
  "mit-daten": 280,
  steuerbefreiung: 250,
};

/** Ein Test, wie der Reporter ihn sieht: Projekt, Beginn und Dauer in Millisekunden */
export interface TestZeit {
  projekt: string;
  beginn: number;
  dauer: number;
}

export interface ProjektDauer {
  projekt: string;
  /** Vom Beginn des ersten bis zum Ende des letzten Tests, in Sekunden */
  sekunden: number;
  grenze: number;
}

export function grenzeFuer(projekt: string): number {
  return DAUER_AUSNAHMEN[projekt] ?? DAUER_GRENZE;
}

/** Dauer je Projekt vom ersten Beginn bis zum letzten Ende, längste zuerst */
export function dauernJeProjekt(tests: readonly TestZeit[]): ProjektDauer[] {
  const spannen = new Map<string, { von: number; bis: number }>();
  for (const { projekt, beginn, dauer } of tests) {
    const spanne = spannen.get(projekt);
    const ende = beginn + dauer;
    if (!spanne) spannen.set(projekt, { von: beginn, bis: ende });
    else spannen.set(projekt, { von: Math.min(spanne.von, beginn), bis: Math.max(spanne.bis, ende) });
  }
  return [...spannen]
    .map(([projekt, { von, bis }]) => ({ projekt, sekunden: Math.round((bis - von) / 1000), grenze: grenzeFuer(projekt) }))
    .sort((a, b) => b.sekunden - a.sekunden || a.projekt.localeCompare(b.projekt));
}

/** Die Zusammenfassung für den Job: alle Projekte mit Dauer und Grenze, die zu langen mit ❌ */
export function zusammenfassung(dauern: readonly ProjektDauer[]): string {
  const zeilen = dauern.map(({ projekt, sekunden, grenze }) => `| ${sekunden > grenze ? "❌ " : ""}${projekt} | ${sekunden} s | ${grenze} s |`);
  return ["| Projekt | Dauer | Grenze |", "| --- | ---: | ---: |", ...zeilen].join("\n");
}
