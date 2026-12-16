import type { Notice } from "./use-action.ts";

/* Meldungen zu eigenen Schriften (#1376), ohne Server-Funktionen, damit Vorschau und Tests sie ohne Datenbank laden */

/** Hinweis nach dem Prüfen eines Layouts und über der Vorschau; Typst nennt die Familien in Kleinbuchstaben */
export function fehlendeSchriftenText(families: readonly string[]): string | null {
  if (families.length === 0) return null;
  const namen = families.map((family) => `„${family}“`).join(", ");
  return families.length === 1
    ? `Das Layout nennt die Schrift ${namen}, die nicht hochgeladen ist. Bis du sie unter „Eigene Schriften“ hochlädst, steht dort eine Ersatzschrift.`
    : `Das Layout nennt die Schriften ${namen}, die nicht hochgeladen sind. Bis du sie unter „Eigene Schriften“ hochlädst, steht dort eine Ersatzschrift.`;
}

type Uploaded = { family: string; style: string; embeddingRestricted: boolean };

/** Meldung nach dem Hochladen mehrerer Dateien: was hochgeladen ist, unter welcher Familie, was die Datei verbietet, was scheiterte */
export function uploadNotice(fonts: readonly Uploaded[], failed: readonly string[]): Notice {
  const teile: string[] = [];
  if (fonts.length > 0) {
    const familien = [...new Set(fonts.map((font) => font.family))];
    teile.push(
      `Hochgeladen: ${fonts.map((font) => `${font.family} ${font.style}`).join(", ")}. Im Layout heißt ${familien.length === 1 ? "die Familie" : "jede Familie"} ${familien.map((f) => `„${f}“`).join(", ")}.`,
    );
  }
  const verboten = fonts.filter((font) => font.embeddingRestricted);
  if (verboten.length > 0)
    teile.push(
      `Laut Datei schränkt der Hersteller das Einbetten ein bei ${verboten.map((font) => `${font.family} ${font.style}`).join(", ")}; prüfe deine Lizenz.`,
    );
  if (failed.length > 0) teile.push(`Nicht hochgeladen: ${failed.join(" · ")}`);
  const tone = failed.length > 0 ? (fonts.length > 0 ? "info" : "danger") : verboten.length > 0 ? "info" : "ok";
  return { tone, text: teile.join(" ") };
}
