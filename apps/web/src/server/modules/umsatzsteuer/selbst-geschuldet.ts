import {
  computeUstva,
  kalenderjahr,
  kalenderjahrZeitraum,
  kennzahlenAusJournal,
  kleinunternehmerVerlauf,
  periodRange,
  schuldetSelbst,
  SELBST_GESCHULDET,
  selbstGeschuldeteUstKonten,
  type VatPeriod,
} from "@haben/core";
import { and, eq, exists, inArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { kleinunternehmerStand } from "../stammdaten/index.ts";
import { buchungenVonBis } from "./vat-journal.ts";

/*
 * In welchen Zeiträumen ein Kleinunternehmer selbst Umsatzsteuer schuldet (§ 13b UStG, innergemeinschaftlicher Erwerb): Nur dann
 * gibt er eine Voranmeldung und die Umsatzsteuererklärung ab (§ 18 Abs. 4a, § 19 Abs. 1 Satz 2 UStG). Aus denselben Buchungen
 * und Kennzahlen (Kz 47, 85, 89, 93) wie die Voranmeldung selbst.
 */

export interface SelbstGeschuldet {
  imZeitraum: (zeitraum: VatPeriod) => boolean;
  imJahr: (year: number) => boolean;
}

/** Buchungen mit einem Steuerschlüssel oder Konto der selbst geschuldeten Steuer */
function mitEigenerSteuer(q: Db | Tx) {
  const l = alias(schema.journalLines, "eigene_steuer");
  const konten = (["SKR03", "SKR04"] as const).flatMap(selbstGeschuldeteUstKonten);
  return exists(
    q
      .select({ eins: sql`1` })
      .from(l)
      .where(and(eq(l.entryId, schema.journalEntries.id), or(inArray(l.taxCode, [...SELBST_GESCHULDET]), inArray(l.account, konten)))),
  );
}

/**
 * Liest die Buchungen mit selbst geschuldeter Steuer einmal, bis zum Ende des Jahres, in dem der Status zuletzt galt; wer nie
 * Kleinunternehmer war, braucht keine
 */
export async function ladeSelbstGeschuldet(q: Db | Tx = db): Promise<SelbstGeschuldet> {
  const verlauf = kleinunternehmerVerlauf(await kleinunternehmerStand(q));
  const zuletzt = verlauf.findLastIndex((a) => a.value);
  if (zuletzt < 0) return { imZeitraum: () => false, imJahr: () => false };
  const regelbesteuertAb = verlauf[zuletzt + 1]?.von;
  const end = regelbesteuertAb ? kalenderjahrZeitraum(kalenderjahr(regelbesteuertAb) + 1).von : "9999-12-31";
  // Ist oder Soll ändert diese Kennzahlen nicht
  const buchungen = (await buchungenVonBis({ start: "0001-01-01", end }, "soll", q, mitEigenerSteuer(q))).map(
    ({ tag, kontenrahmen, versteuerung, zeilen }) => ({
      tag,
      kennzahlen: kennzahlenAusJournal(kontenrahmen, versteuerung, [zeilen]),
    }),
  );
  const schuldet = (von: string, vor: string) => {
    const imZeitraum = buchungen.filter((b) => b.tag >= von && b.tag < vor);
    const summe = (kz: "kz47" | "kz85" | "kz89" | "kz93") => imZeitraum.reduce((s, b) => s + b.kennzahlen[kz], 0);
    // Wie in der Voranmeldung: Bemessungsgrundlage in vollen Euro, Steuer daraus
    return schuldetSelbst(computeUstva({ kz81: 0, kz86: 0, kz66: 0, kz47: summe("kz47"), kz85: summe("kz85"), kz89: summe("kz89"), kz93: summe("kz93") }));
  };
  return {
    imZeitraum: (zeitraum) => {
      const { start, end: vor } = periodRange(zeitraum);
      return schuldet(start, vor);
    },
    imJahr: (year) => schuldet(kalenderjahrZeitraum(year).von, kalenderjahrZeitraum(year + 1).von),
  };
}
