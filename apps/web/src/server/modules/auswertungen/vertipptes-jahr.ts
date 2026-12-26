import { monthOfDate } from "@haben/core";
import { and, asc, eq, isNull, not, notExists, notInArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { formatDate } from "../../../lib/format.ts";
import { db, schema } from "../../db/index.ts";
import { inKalenderjahren } from "../buchhaltung/index.ts";
import type { PreflightIssue } from "../umsatzsteuer/index.ts";

/**
 * Festgeschriebene Buchungen außerhalb der Jahre, die Haben kennt, älteste zuerst: Neue lehnt das Hauptbuch ab
 * (datumGesperrt), ältere stehen noch da. Ohne aufgehobene, bei Rechnungen über ihre Stornorechnung, und ohne die, die nie
 * in eine Voranmeldung gehören (AfA, Privatnutzung, Eröffnung).
 */
async function buchungenMitVertipptemJahr(): Promise<string[]> {
  const e = schema.journalEntries;
  const gegen = alias(e, "gegen");
  const beleg = alias(schema.invoices, "beleg");
  const storno = alias(schema.invoices, "storno");
  const rows = await db
    .select({ date: e.date })
    .from(e)
    .leftJoin(beleg, and(eq(e.sourceType, "invoice"), eq(beleg.id, e.sourceId)))
    .where(
      and(
        not(inKalenderjahren),
        isNull(e.reversesId),
        notInArray(e.sourceType, ["eroeffnung", "asset", "fahrzeug"]),
        notExists(db.select({ id: gegen.id }).from(gegen).where(eq(gegen.reversesId, e.id))),
        // Stornorechnung und Korrektur stehen am Tag der Rechnung; zu stornieren ist die Rechnung
        or(isNull(beleg.id), isNull(beleg.correctsId)),
        notExists(
          db
            .select({ id: storno.id })
            .from(storno)
            .where(and(sql`${storno.correctsId} = ${beleg.id}`, eq(storno.kind, "storno"), eq(storno.status, "final"))),
        ),
      ),
    )
    .orderBy(asc(e.date));
  return rows.map((r) => r.date);
}

/** Der Hinweis der Vorprüfung dazu, in jedem Zeitraum: In welchen die Buchung gehört, weiß nur der Nutzer */
export async function vertipptesJahrHinweis(meldung: boolean): Promise<PreflightIssue[]> {
  const [erste, ...weitere] = await buchungenMitVertipptemJahr();
  if (!erste) return [];
  const wo = meldung ? "in keiner Voranmeldung" : "in keinem Monat";
  const text =
    weitere.length === 0
      ? `Die Buchung vom ${formatDate(erste)} steht ${wo}: Storniere sie und erfasse sie mit richtigem Datum neu.`
      : `${weitere.length + 1} Buchungen, die erste vom ${formatDate(erste)}, stehen ${wo}: Storniere sie und erfasse sie mit richtigem Datum neu.`;
  return [{ tone: "warn", text, link: "/buchungen", buchungsmonat: monthOfDate(erste) }];
}
