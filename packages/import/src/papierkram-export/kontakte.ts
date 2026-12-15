/**
 * Gleichnamige Zeilen aus Kontakte.csv (#3024): Papierkram führt Kunde und Lieferant derselben Firma als zwei Zeilen
 * mit eigener Nummer (Muster aus einem echten Export, keine Formatbeschreibung nennt es). Der Name allein sagt deshalb
 * nicht, ob zwei Zeilen derselbe Kontakt sind; die Nummern entscheiden.
 */
import type { PapierkramExportContact } from "./types.ts";

const FILL = ["strasse", "plz", "ort", "email", "telefon", "ustId", "iban", "notiz"] as const;

/** Name, wie ihn auch die Suche nach vorhandenen Kontakten vergleicht */
export function papierkramContactNameKey(name: string): string {
  return name.trim().toLowerCase();
}

/** Zwei Nummern derselben Rolle widersprechen sich, wenn beide gesetzt und verschieden sind */
function conflicts(a: string, b: string): boolean {
  return a !== "" && b !== "" && a !== b;
}

function sameContact(a: PapierkramExportContact, b: PapierkramExportContact): boolean {
  return !conflicts(a.kundennummer, b.kundennummer) && !conflicts(a.lieferantennummer, b.lieferantennummer);
}

const isCustomer = (c: PapierkramExportContact) => c.art !== "lieferant";
const isSupplier = (c: PapierkramExportContact) => c.art === "lieferant" || c.art === "beide";

/** Die spätere Zeile ergänzt Rolle, Nummer und leere Felder der ersten und überschreibt nichts */
function merged(first: PapierkramExportContact, later: PapierkramExportContact): PapierkramExportContact {
  const customer = isCustomer(first) || isCustomer(later);
  const supplier = isSupplier(first) || isSupplier(later);
  const result: PapierkramExportContact = {
    ...first,
    art: customer && supplier ? "beide" : supplier ? "lieferant" : first.art === "unbekannt" && later.art === "unbekannt" ? "unbekannt" : "kunde",
    kundennummer: first.kundennummer || later.kundennummer,
    lieferantennummer: first.lieferantennummer || later.lieferantennummer,
  };
  for (const field of FILL) result[field] = first[field] || later[field];
  return result;
}

/**
 * Legt gleichnamige Zeilen zusammen, deren Nummern sich nicht widersprechen (Kunde und Lieferant, oder dieselbe Zeile
 * doppelt); zwei Kunden oder zwei Lieferanten mit eigener Nummer bleiben getrennt. Reihenfolge wie in der Datei.
 */
export function mergePapierkramContacts(rows: PapierkramExportContact[]): { contacts: PapierkramExportContact[]; warnings: string[] } {
  const contacts: PapierkramExportContact[] = [];
  const byName = new Map<string, number[]>();
  const repeated = new Set<string>();
  for (const row of rows) {
    const key = papierkramContactNameKey(row.name);
    const slots = byName.get(key) ?? [];
    const slot = slots.find((index) => sameContact(contacts[index]!, row));
    if (slots.length > 0) repeated.add(key);
    if (slot === undefined) {
      byName.set(key, [...slots, contacts.length]);
      contacts.push(row);
    } else {
      contacts[slot] = merged(contacts[slot]!, row);
    }
  }
  if (repeated.size === 0) return { contacts, warnings: [] };
  const joined = rows.length - contacts.length;
  const apart = contacts.length - byName.size;
  const parts = [
    joined > 0 && `${joined} Zeile(n) mit einem Kontakt gleichen Namens zusammengelegt (Kunde und Lieferant)`,
    apart > 0 && `${apart} gleichnamige(r) Kontakt(e) mit eigener Nummer getrennt angelegt`,
  ].filter(Boolean);
  return { contacts, warnings: [`Kontakte.csv: ${repeated.size} Namen stehen mehrfach darin. ${parts.join(", ")}.`] };
}
