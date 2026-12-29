import type { FunktionId } from "./bereiche.ts";
import { NAV_GROUPS, type NavKontext, navLinkSichtbar } from "./navigation.ts";

/**
 * Aktionen der Schnellsuche (#1052): Sie öffnen nur ein Formular oder setzen den Fokus auf einen Knopf, sie führen nie
 * etwas aus. Festschreiben, Senden, Löschen, Stornieren und Mahnen gehören deshalb nicht hierher.
 */
export interface Aktion {
  key: string;
  label: string;
  /** Menüpunkt der Navigation, zu dem das Formular gehört: Ist er nicht sichtbar, fehlt auch die Aktion */
  seite: string;
  /** Bereich ohne eigenen Menüpunkt, der die Aktion zusätzlich ausblendet (`lib/bereiche.ts`) */
  bereich?: Extract<FunktionId, "rechnungserstellung">;
  /** Die Route „neu“ der Seite, sonst die Seite selbst mit `neu`, das dort das Formular öffnet bzw. den Knopf fokussiert */
  to: string;
  search?: { neu: 1 };
  /** Weitere Suchwörter neben dem Namen: Objekt und Verben */
  woerter: string;
}

const NEU = "neu anlegen erstellen erfassen";

export const AKTIONEN: readonly Aktion[] = [
  {
    key: "rechnung",
    label: "Neue Rechnung",
    seite: "/rechnungen",
    bereich: "rechnungserstellung",
    to: "/rechnungen/neu",
    woerter: `rechnung ${NEU} schreiben`,
  },
  {
    key: "wiederkehrende-rechnung",
    label: "Neue wiederkehrende Rechnung",
    // Wiederkehrende Rechnungen bleiben ohne „Rechnungen schreiben“ (docs/einrichtung-fragen.md, Bereiche ausblenden)
    seite: "/rechnungen",
    to: "/rechnungen/wiederkehrend/neu",
    woerter: `rechnung serienrechnung abo vorlage ${NEU}`,
  },
  { key: "angebot", label: "Neues Angebot", seite: "/angebote", to: "/angebote/neu", woerter: `angebot kostenvoranschlag ${NEU} schreiben` },
  { key: "kontakt", label: "Neuer Kontakt", seite: "/kontakte", to: "/kontakte/neu", woerter: `kontakt kunde lieferant ${NEU}` },
  { key: "artikel", label: "Neuer Artikel", seite: "/artikel", to: "/artikel", search: { neu: 1 }, woerter: `artikel leistung katalog ${NEU}` },
  { key: "zeiteintrag", label: "Neuer Zeiteintrag", seite: "/leistungen", to: "/leistungen", search: { neu: 1 }, woerter: `zeit stunden leistung ${NEU}` },
  { key: "textbaustein", label: "Neuer Textbaustein", seite: "/textbausteine", to: "/textbausteine", search: { neu: 1 }, woerter: `text vorlage ${NEU}` },
  {
    key: "beleg-hochladen",
    label: "Beleg hochladen",
    seite: "/belege",
    to: "/belege",
    search: { neu: 1 },
    woerter: "beleg quittung eingangsrechnung neu anlegen erfassen hochladen",
  },
  { key: "dauerbeleg", label: "Neuer Dauerbeleg", seite: "/dauerbelege", to: "/dauerbelege/neu", woerter: `dauerbeleg vertrag abo ${NEU}` },
  { key: "anlage", label: "Anlage übernehmen", seite: "/anlagen", to: "/anlagen/neu", woerter: `anlagegut ${NEU}` },
  {
    key: "umsaetze-importieren",
    label: "Umsätze importieren",
    seite: "/bank",
    to: "/bank",
    search: { neu: 1 },
    woerter: "bank umsatz kontoauszug csv camt datei hochladen importieren",
  },
  { key: "buchung", label: "Buchung erfassen", seite: "/buchungen", to: "/buchungen/neu", woerter: `buchungssatz umbuchung ${NEU}` },
  { key: "mitarbeiter", label: "Mitarbeiter anlegen", seite: "/lohn", to: "/lohn/mitarbeiter/neu", woerter: `mitarbeiter minijob personal ${NEU}` },
];

/**
 * Befehle der Schnellsuche unter „Aktionen“ (#2453): Sie öffnen eine Übersicht statt eines Formulars und hängen an keiner
 * Seite; deshalb findet sie jede Rolle, auch die Steuerberatung.
 */
export interface Befehl {
  key: "tastenkuerzel";
  label: string;
  meta: string;
  woerter: string;
}

export const BEFEHLE: readonly Befehl[] = [
  {
    key: "tastenkuerzel",
    label: "Tastenkürzel anzeigen",
    meta: "Kürzel dieser Seite und globale",
    woerter: "tastenkuerzel tastatur kürzel kuerzel shortcut hilfe tasten",
  },
];

const NAV_LINKS = new Map(NAV_GROUPS.flatMap((group) => group.links.map((link) => [link.to, link] as const)));

/** Name des Menüpunkts, zu dem eine Aktion gehört; steht unter ihr in der Schnellsuche */
export const seiteDerAktion = (aktion: Aktion): string => NAV_LINKS.get(aktion.seite)?.label ?? "";

/** Die Aktionen, deren Seite die Navigation zeigt; die Steuerberatung liest nur und bekommt keine */
export function sichtbareAktionen({ inhaber, ausgeblendet = [], ...kontext }: NavKontext & { inhaber: boolean }): Aktion[] {
  if (!inhaber) return [];
  return AKTIONEN.filter((aktion) => {
    const link = NAV_LINKS.get(aktion.seite);
    if (!link || !navLinkSichtbar(link, { ...kontext, ausgeblendet })) return false;
    return !(aktion.bereich && ausgeblendet.includes(aktion.bereich));
  });
}
