import { and, eq, inArray } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import type { InputTaxSource } from "./vat-figures.ts";

/**
 * Die Einfuhrumsatzsteuer je Beleg aus den Positionen der Kategorie „Einfuhrumsatzsteuer“ (#3648): der Betrag des
 * Bescheids, Netto und Steuer zusammen, für Kz 62. Ein Beleg ohne solche Position fehlt in der Liste. Gilt nur für Belege
 * mit mehreren Kontierungen; trägt der ganze Beleg die Kategorie, rechnet vorsteuer-belege.ts sie aus seinen Beträgen.
 */
async function einfuhrZeilen(ids: readonly string[], q: Db | Tx): Promise<Map<string, number>> {
  const eindeutig = [...new Set(ids)];
  const result = new Map<string, number>();
  if (eindeutig.length === 0) return result;
  const rows = await q
    .select({ documentId: schema.documentSplits.documentId, net: schema.documentSplits.net, tax: schema.documentSplits.tax })
    .from(schema.documentSplits)
    .where(and(inArray(schema.documentSplits.documentId, eindeutig), eq(schema.documentSplits.category, "einfuhrumsatzsteuer")));
  for (const row of rows) result.set(row.documentId, (result.get(row.documentId) ?? 0) + row.net + row.tax);
  return result;
}

/** Zeile der gebuchten oder stornierten Beträge eines Belegs (vorsteuer-belege.ts), soweit die Einfuhrumsatzsteuer sie braucht */
interface Betragszeile {
  documentId: string;
  date: string;
  supplier: string;
  number: string;
  category: string | null;
  vorsteuerAbzug: boolean;
  reverseCharge: string | null;
  /** 1 für die Buchung, −1 für den Storno */
  sign: number;
}

/**
 * Kz 62 aus den Positionen Einfuhrumsatzsteuer eines Belegs mit mehreren Kontierungen (#3648): ein Beleg mit mehreren
 * Kontierungen hat keine Belegkategorie, und der Satz zu 0 % enthält auch den Zoll und gibt sie nicht her. Ein Beleg zählt
 * je Vorzeichen einmal: Buchung und Storno stehen mit ihrem eigenen Datum, auch im selben Zeitraum.
 */
export async function einfuhrAusPositionen(amounts: readonly Betragszeile[], q: Db | Tx): Promise<InputTaxSource[]> {
  const betraege = await einfuhrZeilen(
    amounts.filter((a) => a.category !== "einfuhrumsatzsteuer").map((a) => a.documentId),
    q,
  );
  const jeBelegUndVorzeichen = new Map(amounts.map((a) => [`${a.documentId}|${a.sign}`, a] as const));
  return [...jeBelegUndVorzeichen.values()].flatMap((a) => {
    const betrag = betraege.get(a.documentId);
    if (betrag === undefined || !a.vorsteuerAbzug || a.reverseCharge) return [];
    return [{ documentId: a.documentId, date: a.date, supplier: a.supplier, number: a.number, rate: 0, base: 0, tax: a.sign * betrag }];
  });
}
