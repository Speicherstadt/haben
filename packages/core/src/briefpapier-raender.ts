import { legalStelle } from "./footer-legal.ts";
import { eingebautesLayout, layoutOptionen } from "./layout-katalog.ts";
import { LAYOUT_DOCUMENT_TYPES, type LayoutDocumentType, type LetterheadDesign } from "./letterhead-design.ts";

/*
 * Eigene Ränder neben dem Briefpapier (#665): Trägt das Briefpapier rechts oder links einen Streifen, etwa mit den
 * Firmendaten, wird der Inhalt schmaler und steht daneben. Ganze Millimeter von der Blattkante, auf allen Seiten.
 */

/** Ränder der eingebauten Layouts in mm (DIN 5008 Form B); gelten, wo kein eigener gesetzt ist */
export const LAYOUT_RAENDER = { links: 25, rechts: 20 } as const;

const BLATTBREITE = 210;
/** Darunter drucken viele Drucker nicht */
const RAND_MIN = 10;
/** So breit wie der Brief neben der Randspalte von Elegant und Atelier; schmaler blieben neben Menge und Beträgen keine lesbaren Zeilen */
const INHALT_MIN = 125;
const RAENDER_MAX = BLATTBREITE - INHALT_MIN;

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
  const einzeln = (rand: number, seite: string) => (rand < RAND_MIN ? zuKlein : rand > RAENDER_MAX - RAND_MIN ? zuBreit(seite, RAENDER_MAX - RAND_MIN) : null);
  const fehler = { links: einzeln(links, "Links"), rechts: einzeln(rechts, "Rechts") };
  if (fehler.links || fehler.rechts || links + rechts <= RAENDER_MAX) return fehler;
  return links > rechts ? { links: zuBreit("Links", RAENDER_MAX - rechts), rechts: null } : { links: null, rechts: zuBreit("Rechts", RAENDER_MAX - links) };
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
