/*
 * Welcher Standard-Textbaustein einen Beleg vorfüllt (#1494): der seines Markenprofils (#245) vor dem für alle Marken,
 * Kopf- und Fußtext einzeln. Server (stammdaten/text-blocks.ts) und Editor wählen damit gleich.
 */

interface Baustein {
  kind: "kopf" | "fuss";
  text: string;
  letterheadProfileId: string | null;
}

export interface StandardTexte {
  kopf: string;
  fuss: string;
}

/** `bausteine`: die Standards einer Belegart, nur die des Markenprofils und die für alle */
export function standardAus(bausteine: readonly Baustein[]): StandardTexte {
  const text = (kind: Baustein["kind"]) => {
    const passend = bausteine.filter((b) => b.kind === kind);
    return (passend.find((b) => b.letterheadProfileId) ?? passend[0])?.text ?? "";
  };
  return { kopf: text("kopf"), fuss: text("fuss") };
}

/** Standard einer Belegart für ein Markenprofil aus den Bausteinen des Editors (editorContext) */
export function standardFuerProfil(
  bausteine: readonly (Baustein & { standardFuer: string | null })[],
  belegart: "rechnung" | "angebot",
  profil: string | null,
): StandardTexte {
  return standardAus(bausteine.filter((b) => b.standardFuer === belegart && (b.letterheadProfileId === null || b.letterheadProfileId === profil)));
}

/**
 * Einleitung und Hinweis nach dem Wechsel des Markenprofils: Was noch dem bisherigen Standard entspricht, wird der des
 * neuen Profils; ein selbst geschriebener Text bleibt stehen.
 */
export function texteNachProfilwechsel(texte: { intro: string; note: string }, bisher: StandardTexte, neu: StandardTexte): { intro: string; note: string } {
  const nach = (text: string, alt: string, standard: string) => (text.trim() === alt.trim() ? standard : text);
  return { intro: nach(texte.intro, bisher.kopf, neu.kopf), note: nach(texte.note, bisher.fuss, neu.fuss) };
}
