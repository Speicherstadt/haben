import { addDays, EXPENSE_CATEGORIES, postenOf, resolveOwnAccount, type Kontenrahmen } from "@haben/core";
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, not, or, sql } from "drizzle-orm";
import { belegKategorieSql } from "../../db/beleg-kategorie.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { listCostCenters } from "../kostenstellen/index.ts";
import { loadOwnAccountParents } from "../eigene-konten/index.ts";

const KOSTEN_POSTEN = new Set(["materialaufwand", "personalaufwand", "abschreibungen", "sonstigeAufwendungen"]);
const EINTRAEGE_JE_SEITE = 50;

export interface KostenstellenZeitraum {
  von: string;
  bis: string;
  kostenstelle?: string;
  seite: number;
}

/** 0480/0670 ist bei Kategorie „Hardware“ direkter GWG-Aufwand, bei einer Anlage dagegen Bestandskonto (wie journal-euer.ts). */
function kostenFilter(von: string, bis: string) {
  const l = schema.journalLines;
  const e = schema.journalEntries;
  const gwgKonto = or(
    and(eq(e.kontenrahmen, "SKR03"), eq(l.account, EXPENSE_CATEGORIES.hardware.SKR03)),
    and(eq(e.kontenrahmen, "SKR04"), eq(l.account, EXPENSE_CATEGORIES.hardware.SKR04)),
  );
  const istAnlageBeleg = sql`exists (select 1 from ${schema.documents} d where d.id = ${e.sourceId} and ${belegKategorieSql(sql`d.id`, sql`d.category`)} = 'anlage')`;
  const ohneAnlageGwg = or(not(gwgKonto!), and(ne(e.sourceType, "asset"), or(ne(e.sourceType, "document"), not(istAnlageBeleg))));
  return and(gte(e.date, von), lt(e.date, addDays(bis, 1)), ne(e.sourceType, "eroeffnung"), ohneAnlageGwg);
}

function istKostenkonto(kontenrahmen: Kontenrahmen, sachkonto: string): boolean {
  return (
    sachkonto === EXPENSE_CATEGORIES.kfzSteuer[kontenrahmen] ||
    sachkonto === EXPENSE_CATEGORIES.hardware[kontenrahmen] ||
    KOSTEN_POSTEN.has(postenOf(kontenrahmen, sachkonto) ?? "")
  );
}

/** Aufwandsbuchungen je Kostenstelle und Buchungstag, inklusive Korrekturen und nicht zugeordneter Kosten. */
export async function kostenstellenBericht({ von, bis, kostenstelle, seite }: KostenstellenZeitraum, q: Db | Tx = db) {
  const l = schema.journalLines;
  const e = schema.journalEntries;
  const kosten = kostenFilter(von, bis);
  const [roh, stammdaten, skr03, skr04] = await Promise.all([
    q
      .select({ kontenrahmen: e.kontenrahmen, konto: l.account, code: l.kost1, betrag: sql<number>`sum(${l.debit} - ${l.credit})`.mapWith(Number) })
      .from(l)
      .innerJoin(e, eq(e.id, l.entryId))
      .where(kosten)
      .groupBy(e.kontenrahmen, l.account, l.kost1),
    listCostCenters(q),
    loadOwnAccountParents("SKR03", q),
    loadOwnAccountParents("SKR04", q),
  ]);
  const eigeneKonten = { SKR03: skr03, SKR04: skr04 };
  const erhebliche = roh.filter(({ kontenrahmen, konto }) => istKostenkonto(kontenrahmen, resolveOwnAccount(kontenrahmen, konto, eigeneKonten[kontenrahmen])));
  const stamm = new Map(stammdaten.filter((k) => k.dimension === "kost1").map((k) => [k.code, k.name]));
  const summen = new Map<string | null, number>([[null, 0]]);
  for (const k of stammdaten) if (k.dimension === "kost1" && !k.archivedAt) summen.set(k.code, 0);
  for (const { code, betrag } of erhebliche) summen.set(code, (summen.get(code) ?? 0) + betrag);
  const gruppen = [...summen]
    .map(([code, betrag]) => ({ code, name: code === null ? "Ohne Kostenstelle" : (stamm.get(code) ?? code), betrag }))
    .sort((a, b) => (a.code ?? "").localeCompare(b.code ?? "", "de"));
  if (kostenstelle === undefined) return { gruppen, buchungen: [], weitere: false };

  const code = kostenstelle === "" ? null : kostenstelle;
  const passende = erhebliche.filter((r) => r.code === code);
  const konten = (["SKR03", "SKR04"] as const).flatMap((rahmen) => {
    const nummern = passende.filter((r) => r.kontenrahmen === rahmen).map((r) => r.konto);
    return nummern.length ? [and(eq(e.kontenrahmen, rahmen), inArray(l.account, nummern))] : [];
  });
  if (konten.length === 0) return { gruppen, buchungen: [], weitere: false };
  const buchungen = await q
    .select({ id: l.id, buchungId: e.id, datum: e.date, text: e.description, konto: l.account, soll: l.debit, haben: l.credit })
    .from(l)
    .innerJoin(e, eq(e.id, l.entryId))
    .where(and(kosten, code === null ? isNull(l.kost1) : eq(l.kost1, code), or(...konten)))
    .orderBy(desc(e.date), desc(e.createdAt), asc(l.id))
    .limit(EINTRAEGE_JE_SEITE + 1)
    .offset((seite - 1) * EINTRAEGE_JE_SEITE);
  return { gruppen, buchungen: buchungen.slice(0, EINTRAEGE_JE_SEITE), weitere: buchungen.length > EINTRAEGE_JE_SEITE };
}
