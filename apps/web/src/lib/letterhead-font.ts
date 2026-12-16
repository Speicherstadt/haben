import { LETTERHEAD_FONTS, type LetterheadFont } from "@haben/core";

/** Wert der Auswahl „Schrift“ in der Gestaltung: eine Schrift oder die des Layouts */
export type LetterheadFontChoice = LetterheadFont | "layout";

const FONTS = Object.keys(LETTERHEAD_FONTS) as LetterheadFont[];

/**
 * Dateien je Schrift in packages/dokumente/fonts, ohne Endung; als WOFF2-Teilmenge in src/fonts/letterhead
 * (scripts/letterhead-fonts). Eine Teilmenge ist nach der SIL OFL eine veränderte Fassung und darf keinen reservierten
 * Namen tragen („Lora“, „Source“): Sie heißt intern wie `family`, und so heißt sie auch im CSS.
 */
export const LETTERHEAD_FONT_FILES: Record<LetterheadFont, { regular: string; semibold: string; family: string }> = {
  "plex-sans": { regular: "IBMPlexSans-Regular", semibold: "IBMPlexSans-SemiBold", family: "Belegschrift A" },
  "plex-serif": { regular: "IBMPlexSerif-Regular", semibold: "IBMPlexSerif-SemiBold", family: "Belegschrift B" },
  "source-sans": { regular: "SourceSans3-Regular", semibold: "SourceSans3-Semibold", family: "Belegschrift C" },
  "fira-sans": { regular: "FiraSans-Regular", semibold: "FiraSans-SemiBold", family: "Belegschrift D" },
  figtree: { regular: "Figtree-Regular", semibold: "Figtree-SemiBold", family: "Belegschrift E" },
  inter: { regular: "Inter-Regular", semibold: "Inter-SemiBold", family: "Belegschrift F" },
  "libre-franklin": { regular: "LibreFranklin-Regular", semibold: "LibreFranklin-SemiBold", family: "Belegschrift G" },
  literata: { regular: "Literata-Regular", semibold: "Literata-SemiBold", family: "Belegschrift H" },
  lora: { regular: "Lora-Regular", semibold: "Lora-SemiBold", family: "Belegschrift I" },
  "nunito-sans": { regular: "NunitoSans-Regular", semibold: "NunitoSans-SemiBold", family: "Belegschrift J" },
};

/** Name der WOFF2-Teilmenge in src/fonts/letterhead, ohne reservierten Namen: „letterhead-font-c-semibold“ */
export const subsetFileName = (font: LetterheadFont, weight: "Regular" | "SemiBold"): string =>
  `letterhead-font-${LETTERHEAD_FONT_FILES[font].family.slice(-1).toLowerCase()}-${weight.toLowerCase()}`;

export const isLetterheadFontChoice = (value: string): value is LetterheadFontChoice => value === "layout" || value in LETTERHEAD_FONTS;

/** CSS-Familie, in der sich eine Schrift in der Auswahl zeigt; die Regeln dazu stehen in styles.css („Belegschrift …“) */
export const fontFamilyOf = (font: LetterheadFont): string =>
  `"${LETTERHEAD_FONT_FILES[font].family}", ${LETTERHEAD_FONTS[font].serif ? "serif" : "sans-serif"}`;

/** Schrift, in der ein Eintrag steht: seine eigene; „Wie im Layout“ bleibt in der Schrift der Oberfläche */
export const fontOfItem = (value: string): LetterheadFont | undefined => (value in LETTERHEAD_FONTS ? (value as LetterheadFont) : undefined);

/**
 * Einträge der Auswahl: „Wie im Layout“ allein oben, darunter die Schriften ohne und mit Serifen in der Reihenfolge von
 * LETTERHEAD_FONTS.
 */
export function fontGroups(
  layoutFont: LetterheadFont | undefined,
): { title: string; options: { value: LetterheadFontChoice; label: string; description?: string }[] }[] {
  const option = (font: LetterheadFont) => ({ value: font, label: LETTERHEAD_FONTS[font].name });
  return [
    {
      title: "",
      options: [
        layoutFont
          ? { value: "layout", label: `Wie im Layout (${LETTERHEAD_FONTS[layoutFont].name})` }
          : // Ohne festes Layout (Einstellungen) kann es je Belegart eine andere sein
            { value: "layout", label: "Wie im Layout", description: "Jedes Layout bringt seine Schrift mit" },
      ],
    },
    { title: "Ohne Serifen", options: FONTS.filter((font) => !LETTERHEAD_FONTS[font].serif).map(option) },
    { title: "Mit Serifen", options: FONTS.filter((font) => LETTERHEAD_FONTS[font].serif).map(option) },
  ];
}
