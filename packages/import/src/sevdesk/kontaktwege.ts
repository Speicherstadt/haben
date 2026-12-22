import type { KommunikationEintrag } from "@haben/core";
import type { SevCommunicationWay } from "./types.ts";

/*
 * Kontaktwege aus sevDesk (GET /CommunicationWay) mit dem Zweck in Haben (#916, Tabelle in docs/sevdesk.md). `key` ist die
 * Art aus GET /CommunicationWayKey (OpenAPI https://api.sevdesk.de/openapi.yaml, am echten Konto belegt): 1 Privat,
 * 2 Arbeit, 3 Fax, 4 Mobil, 5 leer, 6 Autobox, 7 Newsletter, 8 Rechnungsadresse. Der Zweck einer E-Mail-Adresse bestimmt,
 * wohin Rechnungen und Mahnungen gehen; nur „Rechnungsadresse“ sagt das selbst, alles andere bleibt Allgemein.
 */

/** Arten der Kontaktwege; Haben fragt jede einzeln ab, damit eine ältere Sicherung nur mit EMAIL lesbar bleibt */
export const SEV_WAY_TYPES = ["EMAIL", "PHONE", "MOBILE", "WEB"] as const;
export type SevWayType = (typeof SEV_WAY_TYPES)[number];

const KEY = { privat: "1", fax: "3", mobil: "4", rechnungsadresse: "8" } as const;

const isMain = (way: SevCommunicationWay) => way.main === true || way.main === "1" || way.main === "true" || way.main === 1;

function telefonZweck(type: string, key: string): string {
  if (type === "MOBILE" || key === KEY.mobil) return "mobil";
  if (key === KEY.fax) return "fax";
  return key === KEY.privat ? "privat" : "arbeit";
}

/**
 * Kontaktwege eines Kontakts: der Hauptweg zuerst, sonst in der Reihenfolge von sevDesk, jeder Wert je Art einmal. Eine
 * Faxnummer steht hinter den Telefonnummern, weil die erste Nummer als `telefon` am Kontakt gilt. Ist die Rechnungsadresse
 * die einzige E-Mail-Adresse, bleibt sie Allgemein: Rechnungen gehen auch so dorthin, und Angebote haben einen Empfänger.
 */
export function mapSevContactWays(ways: readonly SevCommunicationWay[]): KommunikationEintrag[] {
  const rank = (way: SevCommunicationWay) => (isMain(way) ? 0 : String(way.key?.id ?? "") === KEY.fax ? 2 : 1);
  const out: KommunikationEintrag[] = [];
  for (const way of [...ways].sort((a, b) => rank(a) - rank(b))) {
    const wert = way.value?.trim() ?? "";
    const type = way.type?.toUpperCase() ?? "";
    const key = String(way.key?.id ?? "");
    const entry: KommunikationEintrag | null =
      type === "EMAIL"
        ? { art: "email", zweck: key === KEY.rechnungsadresse ? "buchhaltung" : "allgemein", wert }
        : type === "PHONE" || type === "MOBILE"
          ? { art: "telefon", zweck: telefonZweck(type, key), wert }
          : type === "WEB"
            ? { art: "webseite", zweck: "allgemein", wert }
            : null;
    if (!entry || !wert || out.some((e) => e.art === entry.art && e.wert.toLowerCase() === wert.toLowerCase())) continue;
    out.push(entry);
  }
  const mails = out.filter((e) => e.art === "email");
  return out.map((e) => (mails.length === 1 && e.art === "email" ? { ...e, zweck: "allgemein" } : e));
}

/** Kontaktwege je Kontakt, in der Reihenfolge der Antwort */
export function sevWaysByContact(ways: Iterable<SevCommunicationWay>): Map<string, SevCommunicationWay[]> {
  const out = new Map<string, SevCommunicationWay[]>();
  for (const way of ways) {
    const contactId = way.contact?.id;
    if (contactId == null || contactId === "") continue;
    out.set(String(contactId), [...(out.get(String(contactId)) ?? []), way]);
  }
  return out;
}
