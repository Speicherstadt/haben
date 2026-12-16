import { z } from "zod";

const sevId = z.union([z.string(), z.number()]);
const sevNummer = z.union([z.string(), z.number()]).nullish();

/**
 * Debitor- bzw. Kreditornummer eines Kontakts (GET /AccountingContact). Je Kontakt höchstens ein Eintrag; ohne `contact`
 * gehört er zu einem gelöschten Kontakt und nennt nur noch `contactName` (Version 1.0 belegt, test-fixtures/sevdesk).
 * Steht hier statt in types.ts, damit diese Datei unter 400 Zeilen bleibt.
 */
export const sevAccountingContactSchema = z.looseObject({
  id: sevId,
  objectName: z.string().nullish(),
  contact: z.looseObject({ id: sevId, objectName: z.string().nullish() }).nullish(),
  contactName: z.string().nullish(),
  debitorNumber: sevNummer,
  creditorNumber: sevNummer,
});
export type SevAccountingContact = z.infer<typeof sevAccountingContactSchema>;

/*
 * DATEV-Personenkonten aus sevDesk (GET /AccountingContact): Debitor- und Kreditornummer je Kontakt, damit ein
 * DATEV-Export aus Haben dieselben Personenkonten nennt wie der alte Stand (#472). Die Bereiche prüft Haben am Kontakt
 * (10000–69999 Debitor, 70000–99999 Kreditor bei vierstelligen Sachkonten, in SKR03 und SKR04 gleich).
 */

export interface SevPersonenkonto {
  /** Kontakt in sevDesk */
  sevdeskId: string;
  debitor: number | null;
  kreditor: number | null;
}

/** Eintrag zu einem in sevDesk gelöschten Kontakt: nur noch der Name */
export interface SevPersonenkontoOhneKontakt {
  name: string | null;
  debitor: number | null;
  kreditor: number | null;
}

/** Nummer aus Text oder Zahl; nur ganze positive Zahlen, sonst keine */
function nummer(value: string | number | null | undefined): number | null {
  if (value == null) return null;
  const text = String(value).trim();
  return /^\d+$/.test(text) ? Number(text) : null;
}

/**
 * Nummern je Kontakt. Einträge ohne Kontakt (gelöschte Kontakte) stehen unter `ohneKontakt`; ein Kontakt mit mehreren
 * Einträgen behält je Rolle die erste Nummer.
 */
export function mapSevPersonenkonten(entries: Iterable<SevAccountingContact>): { konten: SevPersonenkonto[]; ohneKontakt: SevPersonenkontoOhneKontakt[] } {
  const byContact = new Map<string, SevPersonenkonto>();
  const ohneKontakt: SevPersonenkontoOhneKontakt[] = [];
  for (const e of entries) {
    const sevdeskId = e.contact?.id == null || e.contact.id === "" ? null : String(e.contact.id);
    const debitor = nummer(e.debitorNumber);
    const kreditor = nummer(e.creditorNumber);
    if (debitor === null && kreditor === null) continue;
    if (!sevdeskId) {
      ohneKontakt.push({ name: e.contactName?.trim() || null, debitor, kreditor });
      continue;
    }
    const known = byContact.get(sevdeskId);
    if (known) {
      known.debitor ??= debitor;
      known.kreditor ??= kreditor;
    } else byContact.set(sevdeskId, { sevdeskId, debitor, kreditor });
  }
  return { konten: [...byContact.values()], ohneKontakt };
}
