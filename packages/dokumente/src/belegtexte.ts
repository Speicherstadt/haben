import { SATZ_VORGABE } from "@haben/core";

export const BELEGTEXT_VORLAGEN = [
  {
    slug: "rechnung.zahlung.ueberweisung",
    label: "Zahlung per Überweisung",
    platzhalter: ["faellig"],
    standard: {
      de: SATZ_VORGABE.rechnung,
      en: "Please transfer the amount by {faellig}, quoting the invoice number.",
    },
  },
  {
    slug: "rechnung.zahlung.bereits_bezahlt",
    label: "Bereits bezahlte Rechnung",
    platzhalter: ["bezahlt_am", "bezahlt_ueber"],
    standard: {
      de: "Der Betrag wurde am {bezahlt_am} über {bezahlt_ueber} bezahlt.",
      en: "The amount was paid via {bezahlt_ueber} on {bezahlt_am}.",
    },
  },
  {
    slug: "rechnung.zahlung.lastschrift",
    label: "SEPA-Lastschrift",
    platzhalter: ["betrag", "einzugsdatum", "iban", "mandatsreferenz", "glaeubiger_id"],
    standard: {
      de: "Den Betrag von {betrag} ziehen wir am {einzugsdatum} per SEPA-Lastschrift von Ihrem Konto {iban} ein (Mandatsreferenz {mandatsreferenz}, Gläubiger-ID {glaeubiger_id}). Bitte sorgen Sie für Deckung; überweisen Sie den Betrag nicht.",
      en: "The amount of {betrag} will be collected by SEPA direct debit on {einzugsdatum} from your account {iban} (mandate reference {mandatsreferenz}, creditor identifier {glaeubiger_id}). Please ensure sufficient funds; do not transfer the amount.",
    },
  },
  {
    slug: "rechnung.storno",
    label: "Stornorechnung",
    platzhalter: [],
    standard: {
      de: "Die ursprüngliche Rechnung wird storniert.",
      en: "The original invoice is cancelled.",
    },
  },
  {
    slug: "rechnung.korrektur",
    label: "Rechnungskorrektur",
    platzhalter: [],
    standard: {
      de: "Die ursprüngliche Rechnung wird um den ausgewiesenen Betrag korrigiert.",
      en: "The original invoice is adjusted by the amount shown.",
    },
  },
  {
    slug: "rechnung.zahlung.keine",
    label: "Keine Zahlung erforderlich",
    platzhalter: [],
    standard: { de: "Es ist keine Zahlung erforderlich.", en: "No payment is required." },
  },
  {
    slug: "rechnung.zahlung.skonto",
    label: "Skonto",
    platzhalter: ["skonto_prozent", "skonto_faellig", "skonto_betrag", "zu_zahlen"],
    standard: {
      de: "Bei Zahlung bis zum {skonto_faellig} gewähren wir {skonto_prozent} Skonto ({skonto_betrag}); Sie überweisen dann {zu_zahlen}.",
      en: "If paid by {skonto_faellig}, you may deduct a {skonto_prozent} cash discount ({skonto_betrag}) and transfer {zu_zahlen}.",
    },
  },
  {
    slug: "angebot.schlusssatz",
    label: "Schlusssatz des Angebots",
    platzhalter: ["gueltig"],
    standard: {
      de: SATZ_VORGABE.angebot,
      en: "This quote is valid until {gueltig}. We look forward to your order.",
    },
  },
] as const;

export type BelegtextSlug = (typeof BELEGTEXT_VORLAGEN)[number]["slug"];
export type BelegtextSprache = "de" | "en";

export function belegtextProblem(text: string, slug: BelegtextSlug, sprache: BelegtextSprache): string | null {
  const vorlage = BELEGTEXT_VORLAGEN.find((eintrag) => eintrag.slug === slug)!;
  const benutzt = [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name!);
  const unbekannt = benutzt.find((name) => !vorlage.platzhalter.some((platzhalter) => platzhalter === name));
  if (unbekannt) return `Unbekannter Platzhalter: {${unbekannt}}`;
  const fehlt = vorlage.platzhalter.find((platzhalter) => !benutzt.includes(platzhalter));
  if (fehlt) return `Platzhalter {${fehlt}} fehlt im Text.`;
  if (/[{}]/.test(text.replace(/\{\w+\}/g, ""))) return "Ungültiger Platzhalter.";
  return null;
}
