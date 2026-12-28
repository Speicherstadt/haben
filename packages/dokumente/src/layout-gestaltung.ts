import { type LayoutDocumentType, LOGO_STELLEN, type LogoPosition, logoStellenHinweis } from "@haben/core";
import { nennt } from "./layout-pflicht.ts";
import { LAYOUT_GESTALTUNG, type LayoutGestaltung } from "./layout-schema.ts";

/*
 * Einstellungen der Beleggestaltung, die ein eigenes Layout nicht verwendet (#113). Nur der Blick in den Quelltext wie
 * bei den Pflichtfeldern: Nennt das Layout ein Feld, zählt es als verwendet, auch wenn es das Feld anders deutet. Für
 * eigene Layouts gibt Haben keine Gewähr; das Offensichtliche genügt.
 */

const OPTIONEN = Object.keys(LAYOUT_GESTALTUNG) as LayoutGestaltung[];

/** Wirken auch auf Belege, die immer das eingebaute Layout setzt (Entgeltabrechnung, Steuerbescheinigung): nie aus */
const AUCH_EINGEBAUT: ReadonlySet<LayoutGestaltung> = new Set(["accent", "logo"]);

const zurArt = (art: "beleg" | "mahnung", type: LayoutDocumentType) => (art === "mahnung") === (type === "mahnung");

/**
 * Kennt ein eigenes Layout die Felder zu den Pflichtangaben im Fuß (#1651)? Sonst bekommt es sie nur über legal und die
 * Platzhalter leer, damit nichts doppelt steht; ältere Layouts setzen legal immer.
 */
export const kenntPflichtangabenFelder = (source: string): boolean => nennt(source, "look.legalPosition");

/** Einstellungen, die auf diese Art wirken, deren Felder der Quelltext aber nirgends nennt */
export function ungenutzteGestaltung(source: string, art: "beleg" | "mahnung"): LayoutGestaltung[] {
  const ungenutzt = OPTIONEN.filter((option) => {
    const { felder, belege } = LAYOUT_GESTALTUNG[option];
    return (belege as readonly LayoutDocumentType[]).some((type) => zurArt(art, type)) && !nennt(source, felder);
  });
  // Liest das Layout die Stelle des Logos gar nicht, genügt der Hinweis dazu; der zur Mitte käme doppelt
  return ungenutzt.includes("logoPosition") ? ungenutzt.filter((option) => option !== "logoMitte") : ungenutzt;
}

/** Eigenes Layout mit dem, was es nicht verwendet, und den Stellen des Logos, die es selbst nennt (#1472; fehlt = keine Angabe) */
interface EigenesLayout {
  name: string;
  ungenutzt: readonly LayoutGestaltung[];
  logo?: readonly LogoPosition[] | undefined;
}

/** Eigenes Layout je Belegart; null = eingebautes Layout */
export type LayoutJeBeleg = Record<LayoutDocumentType, EigenesLayout | null>;

export interface GestaltungsHinweis {
  /** Kein Beleg, auf den die Einstellung wirkt, zeigt sie: deaktivieren */
  aus: boolean;
  text: string;
  /** Nur logoStellen: Stellen, an die kein Beleg das Logo setzt; ihre Knöpfe sind aus */
  stellen?: readonly LogoPosition[];
}

export type GestaltungsHinweise = Partial<Record<LayoutGestaltung | "logoStellen", GestaltungsHinweis>>;

const MEHRZAHL: Record<LayoutDocumentType, string> = {
  rechnung: "Rechnungen",
  angebot: "Angebote",
  auftragsbestaetigung: "Auftragsbestätigungen",
  lieferschein: "Lieferscheine",
  mahnung: "Mahnungen",
};

const aufzaehlung = (teile: readonly string[]) => (teile.length < 2 ? (teile[0] ?? "") : `${teile.slice(0, -1).join(", ")} und ${teile.at(-1)}`);

/** „verwendet qr nicht“ bzw. „verwenden weder accent noch palette“, mit den Pfaden wie im Feldvertrag */
function verwendet(felder: string, mehrere: boolean): string {
  const pfade = felder.split("|");
  const verb = mehrere ? "verwenden" : "verwendet";
  return pfade.length === 1 ? `${verb} ${pfade[0]} nicht` : `${verb} weder ${pfade.slice(0, -1).join(", ")} noch ${pfade.at(-1)}`;
}

/** Ob das Layout das Logo nie an diese Stelle setzt: nach seiner Angabe oder, ohne, nach den Feldern im Quelltext */
const ohneStelle = (layout: EigenesLayout | null, stelle: LogoPosition): boolean =>
  layout !== null &&
  (layout.ungenutzt.includes("logoPosition") ||
    (layout.logo !== undefined && !layout.logo.includes(stelle)) ||
    (stelle === "mitte" && layout.ungenutzt.includes("logoMitte")));

/** Hinweis zu den Stellen des Logos, die Layouts selbst ausschließen (#1472), ein Satz je Layout */
function stellenHinweis(layouts: LayoutJeBeleg): GestaltungsHinweis | undefined {
  const { belege } = LAYOUT_GESTALTUNG.logoPosition;
  const betroffen = belege.flatMap((type) => {
    const layout = layouts[type];
    // Liest das Layout die Stelle gar nicht, sagt das schon der Hinweis bei logoPosition
    if (!layout?.logo || layout.ungenutzt.includes("logoPosition")) return [];
    const text = logoStellenHinweis(layout.name, layout.logo);
    return text === null ? [] : [{ type, text }];
  });
  if (betroffen.length === 0) return undefined;
  const texte = [...new Set(betroffen.map(({ text }) => text))];
  // Ein Satz genügt, wenn er für alle Belege gilt; sonst steht vor jedem, welche er betrifft
  const jeLayout = texte.map((text) => `Betrifft ${aufzaehlung(betroffen.filter((einer) => einer.text === text).map(({ type }) => MEHRZAHL[type]))}: ${text}`);
  return {
    aus: false,
    text: texte.length === 1 && betroffen.length === belege.length ? texte[0]! : jeLayout.join(" "),
    stellen: LOGO_STELLEN.filter((stelle) => belege.every((type) => ohneStelle(layouts[type], stelle))),
  };
}

/**
 * Hinweis je Einstellung, die auf mindestens einem Beleg nichts ändert. Aus ist sie nur, wenn sie auf keinem Beleg mehr
 * wirkt; wirkt sie noch auf ein eingebautes oder ein anderes eigenes Layout, nennt der Hinweis die Belegarten ohne.
 */
export function gestaltungsHinweise(layouts: LayoutJeBeleg): GestaltungsHinweise {
  const stellen = stellenHinweis(layouts);
  const hinweise: GestaltungsHinweise = stellen ? { logoStellen: stellen } : {};
  for (const option of OPTIONEN) {
    const { felder, belege } = LAYOUT_GESTALTUNG[option];
    const ohne = (belege as readonly LayoutDocumentType[]).filter(
      // Schließt das Layout die Mitte selbst aus, sagt das schon der Hinweis bei logoStellen
      (type) => layouts[type]?.ungenutzt.includes(option) && !(option === "logoMitte" && layouts[type].logo?.includes("mitte") === false),
    );
    if (ohne.length === 0) continue;
    const namen = [...new Set(ohne.map((type) => layouts[type]!.name))];
    const satz = `${namen.length === 1 ? "Das Layout" : "Die Layouts"} ${aufzaehlung(namen.map((n) => `„${n}“`))} ${verwendet(felder, namen.length > 1)}.`;
    const ueberall = ohne.length === belege.length;
    const text = ueberall ? satz : `Wirkt nicht auf ${aufzaehlung(ohne.map((type) => MEHRZAHL[type]))}: ${satz}`;
    if (option !== "logoMitte") {
      hinweise[option] = { aus: ueberall && !AUCH_EINGEBAUT.has(option), text };
      continue;
    }
    // Nur „Mitte“ wirkt dort nicht, die Stelle sonst schon; aus heißt hier: der Knopf „Mitte“ ist aus. Mittig setzt auch
    // kein Layout, das die Stelle gar nicht liest (Hinweis bei logoPosition)
    const aus = belege.every((type) => ohneStelle(layouts[type], "mitte"));
    hinweise[option] = { aus, text: `${text} „Mitte“ steht dort rechts.` };
  }
  return hinweise;
}
