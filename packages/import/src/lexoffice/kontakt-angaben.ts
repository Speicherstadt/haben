import { type KommunikationEintrag, normalizeTelefon, splitEmails } from "@haben/core";
import { LEITWEG_ID_FORM } from "../leitweg-id.ts";
import type { LexContact } from "./types.ts";

/*
 * Weitere Angaben eines Kontakts (#4517, developers.lexware.io, Contacts Endpoint): Kontaktwege, Ansprechpartner,
 * Leitweg-ID, unsere Lieferantennummer und Notiz. Wofür business, office, private und other stehen und wohin Lexware Office
 * Belege sendet, sagt die Doku nicht; jede E-Mail-Adresse bleibt deshalb Allgemein.
 */

const PHONE_PURPOSES = { business: "arbeit", office: "arbeit", mobile: "mobil", private: "privat", other: "arbeit", fax: "fax" } as const;

const text = (value: string | null | undefined) => value?.trim() ?? "";

/** Kontaktwege, jeder Wert je Art einmal. Fax steht hinten, weil die erste Nummer als `telefon` am Kontakt gilt. */
function contactWays(c: LexContact): KommunikationEintrag[] {
  const { business, office, private: home, other } = c.emailAddresses ?? {};
  const emails = [business, office, home, other]
    .flatMap((list) => list ?? [])
    .flatMap(splitEmails)
    .map((wert): KommunikationEintrag => ({ art: "email", zweck: "allgemein", wert }));
  const phones = (Object.keys(PHONE_PURPOSES) as (keyof typeof PHONE_PURPOSES)[]).flatMap((key) =>
    (c.phoneNumbers?.[key] ?? [])
      .map(normalizeTelefon)
      .filter(Boolean)
      .map((wert): KommunikationEintrag => ({ art: "telefon", zweck: PHONE_PURPOSES[key], wert })),
  );
  const ways = new Map<string, KommunikationEintrag>();
  for (const way of [...emails, ...phones]) {
    const key = `${way.art} ${way.wert.toLowerCase()}`;
    if (!ways.has(key)) ways.set(key, way);
  }
  return [...ways.values()];
}

export interface LexContactPerson {
  name: string;
  email: string;
  telefon: string;
  /** Der Hauptansprechpartner; ihn druckt Lexware Office auf die Belege */
  primary: boolean;
}

export interface LexContactDetails {
  ways: KommunikationEintrag[];
  persons: LexContactPerson[];
  /** Leer, wenn Lexware Office keine nennt oder der Wert keine Leitweg-ID ist; dann steht er in `kaeuferreferenz` */
  leitwegId: string;
  /** Wert ohne die Form einer Leitweg-ID: Mit Leitweg-ID schlägt Haben XRechnung vor. Nur die Public API nennt ihn */
  kaeuferreferenz: string;
  unsereLieferantennummer: string;
  /** Notiz aus Lexware Office, darunter Angaben, für die der Kontakt in Haben kein Feld hat */
  note: string;
}

export function mapLexContactDetails(c: LexContact): LexContactDetails {
  const buyerReference = text(c.xRechnung?.buyerReference);
  const isLeitwegId = LEITWEG_ID_FORM.test(buyerReference);
  const taxNumber = text(c.company?.taxNumber);
  return {
    ways: contactWays(c),
    persons: (c.company?.contactPersons ?? [])
      .map((p) => ({
        name: [text(p.firstName), text(p.lastName)].filter(Boolean).join(" "),
        email: text(p.emailAddress),
        telefon: normalizeTelefon(text(p.phoneNumber)),
        primary: p.primary === true,
      }))
      .filter((p) => p.name),
    leitwegId: isLeitwegId ? buyerReference : "",
    kaeuferreferenz: isLeitwegId ? "" : buyerReference,
    unsereLieferantennummer: text(c.xRechnung?.vendorNumberAtCustomer),
    note: [text(c.note), taxNumber && `Steuernummer: ${taxNumber}`].filter(Boolean).join("\n"),
  };
}
