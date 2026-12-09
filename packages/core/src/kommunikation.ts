import { joinEmails, splitEmails } from "./email-list.ts";
import { normalizeTelefon } from "./telefon.ts";

/**
 * Kontaktwege eines Kontakts (#912): E-Mail-Adressen, Telefonnummern und Webseiten, je mit Zweck. Die Liste steht am
 * Kontakt in `kommunikation`; `email` und `telefon` sind daraus abgeleitete Texte für Suche, API und Import.
 */
export const KOMMUNIKATION_ZWECKE = {
  email: { allgemein: "Allgemein", angebote: "Angebote", buchhaltung: "Buchhaltung", mahnungen: "Mahnungen", "e-rechnung": "E-Rechnung" },
  telefon: { arbeit: "Arbeit", mobil: "Mobil", privat: "Privat", fax: "Fax" },
  webseite: { allgemein: "Allgemein" },
} as const;

export type KommunikationArt = keyof typeof KOMMUNIKATION_ZWECKE;

export interface KommunikationEintrag {
  art: KommunikationArt;
  zweck: string;
  wert: string;
}

/** Höchstens so viele Einträge je Art; bei E-Mails der Höchstwert der Empfängerliste im Versand */
export const MAX_KOMMUNIKATION_JE_ART = 5;

/** Die Art der Belege, die einen Versand brauchen, und die Zwecke, die für sie gelten (spezifischste zuerst) */
export const VERSAND_STUFEN = {
  rechnung: ["e-rechnung", "buchhaltung", "allgemein"],
  mahnung: ["mahnungen", "buchhaltung", "allgemein"],
  angebot: ["angebote", "allgemein"],
} as const satisfies Record<string, readonly string[]>;

export type Versandart = keyof typeof VERSAND_STUFEN;

const emailsMit = (liste: KommunikationEintrag[], zweck: string) => liste.filter((e) => e.art === "email" && e.zweck === zweck).map((e) => e.wert);

/**
 * Die erste Stufe eines Versands, zu der Adressen da sind, samt ihrem Zweck; null, wenn keine Stufe Adressen hat. Die
 * allgemeineren Stufen bekommen dann nichts, auch keine Kopie.
 */
export function empfaengerStufe(liste: KommunikationEintrag[], versand: Versandart): { zweck: string; adressen: string[] } | null {
  for (const zweck of VERSAND_STUFEN[versand]) {
    const adressen = emailsMit(liste, zweck);
    if (adressen.length > 0) return { zweck, adressen };
  }
  return null;
}

/**
 * Empfänger eines Versands: die Adressen der ersten Stufe, zu der welche da sind. So geht eine Rechnung an das
 * E-Rechnungs-Postfach allein und nicht zusätzlich an die Buchhaltung.
 */
export function empfaengerFuer(liste: KommunikationEintrag[], versand: Versandart): string[] {
  return empfaengerStufe(liste, versand)?.adressen ?? [];
}

/**
 * Käuferadressen für die E-Rechnung: BT-49 (elektronische Adresse) ist die erste E-Rechnungs-Adresse, sonst wie bisher
 * die erste E-Mail-Adresse; BT-58 (Kontakt-E-Mail) die erste Buchhaltungs-, sonst die erste Allgemein-Adresse.
 */
export function einvoiceAdressen(liste: KommunikationEintrag[]): { bt49: string; bt58: string } {
  const erste = (zweck: string) => emailsMit(liste, zweck)[0] ?? "";
  const alle = liste.filter((e) => e.art === "email").map((e) => e.wert);
  return {
    bt49: erste("e-rechnung") || (alle[0] ?? ""),
    bt58: erste("buchhaltung") || erste("allgemein"),
  };
}

/**
 * Die Kontaktwege eines Kontakts. Fehlt die Liste, obwohl `email` oder `telefon` gesetzt sind, leitet Haben sie aus den
 * Texten ab: Die Umzüge aus sevDesk, Lexware Office, FastBill und MOCO vor #912 schrieben nur diese Texte, und solche
 * Kontakte sollen Rechnungen und E-Rechnungen weiter versenden können.
 */
export function kontaktwege(contact: {
  kommunikation?: KommunikationEintrag[] | null;
  email?: string | null;
  telefon?: string | null;
}): KommunikationEintrag[] {
  return contact.kommunikation && contact.kommunikation.length > 0
    ? contact.kommunikation
    : kommunikationAusText({ email: contact.email ?? undefined, telefon: contact.telefon ?? undefined });
}

/**
 * Empfänger eines Belegs: die Stufe des Versands, dazu eine Adresse auf dem Beleg, die der Kontakt nicht mehr führt
 * (sie bleibt vorn). Führt der Kontakt die Belegadresse selbst, aber keine Stufe passt, geht sie bei Rechnung und
 * Mahnung hinaus; ein Angebot soll nie an das E-Rechnungs-Postfach.
 */
export function empfaengerFuerBeleg(liste: KommunikationEintrag[], versand: Versandart, belegEmail: string): { adressen: string[]; vomBeleg: boolean } {
  const bekannt = liste.filter((e) => e.art === "email").map((e) => e.wert.toLowerCase());
  const beleg = belegEmail.trim();
  const nurBeleg = beleg !== "" && !bekannt.includes(beleg.toLowerCase());
  const stufe = empfaengerStufe(liste, versand);
  if (stufe) return { adressen: nurBeleg ? [beleg, ...stufe.adressen] : stufe.adressen, vomBeleg: false };
  if (nurBeleg) return { adressen: [beleg], vomBeleg: true };
  // Führt der Kontakt die Belegadresse, aber keine Stufe passt: Rechnung und Mahnung gehen an die Adresse auf dem Beleg,
  // ein Angebot nicht, damit es nie im E-Rechnungs-Postfach landet.
  return beleg && versand !== "angebot" ? { adressen: [beleg], vomBeleg: false } : { adressen: [], vomBeleg: false };
}

/** Der Text der E-Mail-Adressen für email: alle, mit Komma getrennt */
export function emailText(liste: KommunikationEintrag[]): string {
  return joinEmails(liste.filter((e) => e.art === "email").map((e) => e.wert));
}

/** Die erste Telefonnummer für telefon (Suche, API-Text, Umzug); leer, wenn keine da ist */
export function telefonText(liste: KommunikationEintrag[]): string {
  return liste.find((e) => e.art === "telefon")?.wert ?? "";
}

/**
 * Liste aus den Textfeldern email und telefon, für Aufrufe ohne Liste (API, CSV-Import, Umzug). Ein fehlendes Feld bleibt
 * unverändert. Adressen behalten den Zweck, den sie bisher hatten; neue kommen als Allgemein dazu. Die Telefonnummer
 * ersetzt die erste Nummer und behält deren Zweck; weitere Nummern und Webseiten bleiben. Ohne bisherige Liste gelten
 * Allgemein (E-Mail) und Arbeit (Telefon).
 */
export function kommunikationAusText(text: { email?: string; telefon?: string }, bisher: KommunikationEintrag[] = []): KommunikationEintrag[] {
  const alle = (art: KommunikationArt) => bisher.filter((e) => e.art === art);
  const zweckVon = (art: KommunikationArt, wert: string) =>
    bisher.find((e) => e.art === art && e.wert.toLowerCase() === wert.toLowerCase())?.zweck ?? "allgemein";
  const emails: KommunikationEintrag[] =
    text.email === undefined ? alle("email") : splitEmails(text.email).map((wert) => ({ art: "email", zweck: zweckVon("email", wert), wert }));
  const telefone = alle("telefon");
  const nummer = text.telefon === undefined ? undefined : normalizeTelefon(text.telefon);
  const telefonListe: KommunikationEintrag[] =
    nummer === undefined
      ? telefone
      : [...(nummer ? [{ art: "telefon" as const, zweck: telefone[0]?.zweck ?? "arbeit", wert: nummer }] : []), ...telefone.slice(1)];
  return [...emails, ...telefonListe, ...alle("webseite")];
}
