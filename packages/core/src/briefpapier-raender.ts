import { legalStelle } from "./footer-legal.ts";
import { eingebautesLayout, layoutOptionen } from "./layout-katalog.ts";
import { LAYOUT_DOCUMENT_TYPES, type LayoutDocumentType, type LetterheadDesign, type LetterheadDesignInput } from "./letterhead-design.ts";

/*
 * Eigene Ränder neben dem Briefpapier (#665): Trägt das Briefpapier rechts oder links einen Streifen, etwa mit den
 * Firmendaten, wird der Inhalt schmaler und steht daneben. Ganze Millimeter von der Blattkante, auf allen Seiten.
 */

/** Ränder der eingebauten Layouts in mm (DIN 5008 Form B); gelten, wo kein eigener gesetzt ist */
export const LAYOUT_RAENDER = { links: 25, rechts: 20 } as const;

/** Ohne Briefpapier gilt alles wieder wie im Layout; ein neues soll weder Fuß noch Ränder unbemerkt ändern */
export const OHNE_BRIEFPAPIER = { footerHidden: false, backgroundMarginLeft: null, backgroundMarginRight: null } satisfies LetterheadDesignInput;

const BLATTBREITE = 210;
/** Darunter drucken viele Drucker nicht */
const RAND_MIN = 10;
/** So breit wie der Brief neben der Randspalte von Elegant und Atelier; schmaler blieben neben Menge und Beträgen keine lesbaren Zeilen */
const INHALT_MIN = 125;
const RAENDER_MAX = BLATTBREITE - INHALT_MIN;
const RAND_MAX = RAENDER_MAX - RAND_MIN;

export interface BriefpapierRaender {
  links: number;
  rechts: number;
}

type RandWahl = Partial<Pick<LetterheadDesign, "backgroundMarginLeft" | "backgroundMarginRight">>;

const zuKlein = `Zu klein: mindestens ${RAND_MIN} mm, oder lass das Feld leer.`;
const zuBreit = (seite: string, hoechstens: number) =>
  `Zu breit: ${seite} gehen höchstens ${hoechstens} mm, sonst bleiben für den Inhalt keine ${INHALT_MIN} mm.`;

/** Warum sich die Ränder nicht verwenden lassen, je Seite; null = in Ordnung. Reicht die Breite nicht, meldet es der größere Rand */
export function raenderFehler(wahl: RandWahl): { links: string | null; rechts: string | null } {
  const { links, rechts } = mitVorgaben(wahl);
  const fehler = { links: einzelnerFehler("Links", links, rechts), rechts: einzelnerFehler("Rechts", rechts, links) };
  if (fehler.links || fehler.rechts || links + rechts <= RAENDER_MAX) return fehler;
  return links > rechts ? { links: zuBreit("Links", RAENDER_MAX - rechts), rechts: null } : { links: null, rechts: zuBreit("Rechts", RAENDER_MAX - links) };
}

const einzelnerFehler = (seite: string, rand: number, anderer: number): string | null =>
  rand < RAND_MIN ? zuKlein : rand > RAND_MAX ? zuBreit(seite, groessterRand(anderer)) : null;

/** Was neben dem anderen Rand geht, solange der selbst zulässig ist */
const groessterRand = (anderer: number) => (anderer >= RAND_MIN && anderer <= RAND_MAX ? RAENDER_MAX - anderer : RAND_MAX);

/** Zulässige Werte je Seite in mm, die obere Grenze neben dem jetzigen Rand der anderen */
export function randGrenzen(wahl: RandWahl): { min: number; max: BriefpapierRaender } {
  const { links, rechts } = mitVorgaben(wahl);
  return { min: RAND_MIN, max: { links: groessterRand(rechts), rechts: groessterRand(links) } };
}

const mitVorgaben = (wahl: RandWahl): BriefpapierRaender => ({
  links: wahl.backgroundMarginLeft ?? LAYOUT_RAENDER.links,
  rechts: wahl.backgroundMarginRight ?? LAYOUT_RAENDER.rechts,
});

/** Die Ränder, sobald einer gesetzt ist; null = wie im Layout, auch bei Unzulässigem, etwa während der Eingabe neben der Vorschau */
export function briefpapierRaender(wahl: RandWahl): BriefpapierRaender | null {
  if ((wahl.backgroundMarginLeft ?? null) === null && (wahl.backgroundMarginRight ?? null) === null) return null;
  const { links, rechts } = raenderFehler(wahl);
  return links || rechts ? null : mitVorgaben(wahl);
}

/**
 * Belegarten, deren eingebautes Layout die Angaben in eine Randspalte setzt (Elegant, Atelier): Sie füllt das Blatt bis
 * zum rechten Rand, eigene Ränder wirken dort nicht.
 */
export function belegeMitRandspalte({ layouts, layoutOptions }: Pick<LetterheadDesign, "layouts" | "layoutOptions">): LayoutDocumentType[] {
  return LAYOUT_DOCUMENT_TYPES.filter((type) => {
    const ref = layouts[type];
    const layout = ref.kind === "eingebaut" ? eingebautesLayout(ref.id) : undefined;
    return layout !== undefined && legalStelle(layout, layoutOptionen(layout, layoutOptions[layout.id]), "layout") === "rand";
  });
}
