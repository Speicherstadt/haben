import { type KommunikationEintrag, normalizeTelefon, splitEmails } from "@haben/core";
import type { SevCommunicationWay } from "./types.ts";

/*
 * Kontaktwege aus sevDesk (GET /CommunicationWay) mit dem Zweck in Haben (#916, Tabelle in docs/sevdesk-kontakte.md). `key` ist die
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

/** Ein Eintrag von sevDesk als Kontaktwege; ein E-Mail-Feld kann wie in Haben mehrere Adressen nennen */
function entriesOf(way: SevCommunicationWay): KommunikationEintrag[] {
  const type = way.type?.toUpperCase() ?? "";
  const key = String(way.key?.id ?? "");
  if (type === "EMAIL")
    return splitEmails(way.value).map((wert) => ({ art: "email", zweck: key === KEY.rechnungsadresse ? "buchhaltung" : "allgemein", wert }));
  const wert = normalizeTelefon(way.value ?? "");
  if (!wert) return [];
  if (type === "PHONE" || type === "MOBILE") return [{ art: "telefon", zweck: telefonZweck(type, key), wert }];
  return type === "WEB" ? [{ art: "webseite", zweck: "allgemein", wert }] : [];
}

/**
 * Kontaktwege eines Kontakts: der Hauptweg zuerst, sonst in der Reihenfolge von sevDesk. Eine Faxnummer steht immer hinter
 * den Telefonnummern, auch als Hauptweg, weil die erste Nummer als `telefon` am Kontakt gilt. Jeder Wert kommt je Art einmal;
 * steht eine E-Mail-Adresse auch als Rechnungsadresse in sevDesk, gilt dieser Zweck.
 */
export function mapSevContactWays(ways: readonly SevCommunicationWay[]): KommunikationEintrag[] {
  const rank = (way: SevCommunicationWay) => (String(way.key?.id ?? "") === KEY.fax && way.type?.toUpperCase() === "PHONE" ? 2 : isMain(way) ? 0 : 1);
  const out = new Map<string, KommunikationEintrag>();
  for (const entry of [...ways].sort((a, b) => rank(a) - rank(b)).flatMap(entriesOf)) {
    const id = `${entry.art} ${entry.wert.toLowerCase()}`;
    const known = out.get(id);
    if (!known) out.set(id, entry);
    else if (entry.zweck === "buchhaltung") out.set(id, { ...known, zweck: entry.zweck });
  }
  return [...out.values()];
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
