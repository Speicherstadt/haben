import { istForderungskonto, istOffenerPostenKonto, kalenderjahr, type Kontenrahmen } from "@haben/core";
import { eq, sql } from "drizzle-orm";
import { type Db, schema, type Tx } from "../../db/index.ts";

/*
 * Ein gebuchter DATEV-Stapel trägt Forderungen bzw. Verbindlichkeiten seines Jahres schon im Journal. Ein offener Posten aus
 * demselben Jahr stünde mit der Übernahme (legacy-open-uebernahme.ts) ein zweites Mal darin, und umgekehrt. Verglichen wird
 * je Kalenderjahr und Richtung, nicht je Nummer: Belegfeld 1 trägt sie nicht zuverlässig.
 */

type Richtung = "einnahme" | "ausgabe";

export const postenSchluessel = ({ date, direction }: { date: string; direction: Richtung }): string => `${kalenderjahr(date)}|${direction}`;

export const POSTEN_IM_STAPEL = "Das Jahr ist aus dem DATEV-Stapel gebucht, der Posten steht damit schon im Journal. Fehlt er dort, erfasse ihn von Hand";

/** Jahre und Richtungen, in denen ein gebuchter Stapel auf Forderungen oder Verbindlichkeiten bucht */
export async function gebuchtePosten(q: Db | Tx, kontenrahmen: Kontenrahmen): Promise<Set<string>> {
  const [e, z, x] = [schema.journalEntries, schema.journalLines, schema.externalImports];
  const rows = await q
    .selectDistinct({ date: e.date, account: z.account })
    .from(x)
    .innerJoin(e, eq(e.id, x.entryId))
    .innerJoin(z, eq(z.entryId, e.id))
    .where(sql`${x.kind} = 'journal' and ${x.payload}->'evidence' ? 'datev'`);
  return new Set(
    rows
      .filter((r) => istOffenerPostenKonto(kontenrahmen, r.account))
      .map((r) => postenSchluessel({ date: r.date, direction: istForderungskonto(kontenrahmen, r.account) ? "einnahme" : "ausgabe" })),
  );
}

/** Offene Posten aus dem Altbestand, die schon als Rechnung oder Beleg in Haben stehen */
export async function uebernommenePosten(tx: Tx): Promise<{ number: string; date: string; direction: Richtung }[]> {
  const v = schema.lexofficeVouchers;
  const felder = { number: v.number, date: v.date, direction: v.direction };
  const [rechnungen, belege] = [
    await tx.select(felder).from(v).innerJoin(schema.invoices, eq(schema.invoices.lexofficeVoucherId, v.id)),
    await tx.select(felder).from(v).innerJoin(schema.documents, eq(schema.documents.lexofficeVoucherId, v.id)),
  ];
  return [...rechnungen, ...belege];
}
