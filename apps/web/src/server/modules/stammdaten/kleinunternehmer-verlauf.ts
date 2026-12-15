import {
  kleinunternehmerAm,
  type KleinunternehmerAenderung,
  type KleinunternehmerStand,
  kleinunternehmerVerlauf,
  kalenderjahrZeitraum,
  kalenderjahr,
} from "@haben/core";
import { and, eq, lt, sql } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { today } from "../../today.ts";
import { lastDayOfMonth, loadCompany } from "./company.ts";

/*
 * Kleinunternehmer (§ 19 UStG) im Verlauf, aus dem Änderungsprotokoll der Firmendaten. Der Tag eines Wechsels ist der
 * Zeitpunkt der Umstellung, außer der Snapshot nennt „Regelbesteuerung ab“ (#2772); dann gilt dieser Tag und bis zum
 * Vortag der Kleinunternehmer (packages/core/src/kleinunternehmer-stand.ts). Der Zeitpunkt im Protokoll bleibt echt.
 */

/**
 * Kleinunternehmer an einem Tag. Liefert eine Funktion Datum (JJJJ-MM-TT, deutsche Zeit) → Status am Ende dieses Tages;
 * vor dem ersten Eintrag gilt der erste bekannte fachlich gespeicherte Stand. Unbenutzte technische Vorgaben zählen nicht
 * als Regelbesteuerung. Einschalten geht nur, solange im Jahr nichts gebucht ist (auswertungen/settings-guard.ts),
 * ausschalten jederzeit, mit einem früheren Tag nur, solange ab ihm nichts festgehalten ist (regelbesteuerung-ab.ts).
 *
 * Für alles, was frühere Zeiträume betrifft: Wer zum Jahreswechsel auf Kleinunternehmer umstellt, schuldet die
 * Voranmeldung für Dezember und die Umsatzsteuererklärung des Vorjahres trotzdem.
 */
export async function kleinunternehmerHistory(q: Db | Tx = db): Promise<(date: string) => boolean> {
  const stand = await kleinunternehmerStand(q);
  return (date) => kleinunternehmerAm(stand, date);
}

type Snapshot = Record<string, unknown> | null;

/** Die Änderungen aus dem Protokoll als Daten, etwa für Formulare, die den Stand an einem gewählten Tag brauchen */
export async function kleinunternehmerStand(q: Db | Tx = db): Promise<KleinunternehmerStand> {
  const rows = await q
    .select({
      seq: schema.auditLog.seq,
      at: schema.auditLog.at,
      actor: schema.auditLog.actor,
      action: schema.auditLog.action,
      oldValue: schema.auditLog.oldValue,
      newValue: schema.auditLog.newValue,
    })
    .from(schema.auditLog)
    .where(eq(schema.auditLog.tableName, "company"))
    .orderBy(schema.auditLog.seq);
  // Alte Snapshots ohne Kennzeichnung bleiben konservativ erhalten. Neue Verwaltungsupdates bestätigen
  // keine Besteuerungsart; tatsächliche Statusänderungen (auch Übernahmen) bleiben fachlich wirksam, ebenso ein neuer
  // Tag für „Regelbesteuerung ab“.
  const settings = rows.filter((r) => {
    const after = r.newValue as Snapshot;
    const before = r.oldValue as Snapshot;
    if (typeof after?.kleinunternehmer !== "boolean") return false;
    if (!Object.hasOwn(after, "firmendaten_gespeichert_at")) return true;
    return (
      r.action === "INSERT" ||
      after.kleinunternehmer !== before?.kleinunternehmer ||
      (after.regelbesteuerung_ab ?? null) !== (before?.regelbesteuerung_ab ?? null) ||
      (after.firmendaten_gespeichert_at !== null && after.firmendaten_gespeichert_at !== before?.firmendaten_gespeichert_at)
    );
  });
  const firstSetting = settings.find((r) => !defaultCompanyAudit(r));
  // Wer bereits vor der Firmeneinrichtung gebucht oder übermittelt hat, hat die Vorgaben fachlich verwendet.
  // Nach Kettenposition vergleichen: Mehrere Schritte in einer Transaktion haben denselben Zeitstempel.
  const [used] =
    firstSetting && rows.some(defaultCompanyAudit)
      ? await q
          .select({ seq: schema.auditLog.seq })
          .from(schema.auditLog)
          .where(
            and(
              lt(schema.auditLog.seq, firstSetting.seq),
              sql`(${schema.auditLog.tableName} in ('journal_entries', 'cash_entries')
        or (${schema.auditLog.tableName} = 'invoices' and ${schema.auditLog.newValue}->>'status' = 'final')
        or (${schema.auditLog.tableName} = 'documents' and ${schema.auditLog.newValue}->>'status' = 'gebucht')
        or (${schema.auditLog.tableName} = 'vat_returns' and ${schema.auditLog.newValue}->>'status' = 'sent'))`,
            ),
          )
          .limit(1)
      : [];
  // Nur die unbestätigte Erstanlage auslassen, keine bestätigte Einstellung und keinen späteren Wechsel.
  const aenderungen = settings.filter((r) => used || !defaultCompanyAudit(r)).map(aenderungAus);
  return { aenderungen, aktuell: (await loadCompany(q)).kleinunternehmer };
}

function aenderungAus(row: { at: Date; newValue: unknown }): KleinunternehmerAenderung {
  const snapshot = row.newValue as { kleinunternehmer: boolean; regelbesteuerung_ab?: unknown };
  const ab = snapshot.regelbesteuerung_ab;
  // Nur ohne Kleinunternehmer (CHECK company_regelbesteuerung_ab); ein Tag aus der Datenbank kommt als JJJJ-MM-TT
  if (!snapshot.kleinunternehmer && typeof ab === "string") return { date: ab.slice(0, 10), value: false, ab: true };
  return { date: today(row.at), value: snapshot.kleinunternehmer };
}

function defaultCompanyAudit(row: { actor: string | null; action: string; newValue: unknown }): boolean {
  const snapshot = row.newValue as Snapshot;
  if (row.action !== "INSERT" || snapshot?.kleinunternehmer !== false) return false;
  if (Object.hasOwn(snapshot, "firmendaten_gespeichert_at")) return snapshot.firmendaten_gespeichert_at === null;
  return row.actor === "system:setup" && snapshot.name === "";
}

/** Kleinunternehmer in einem Voranmeldungszeitraum: Stand am Monatsende */
export async function kleinunternehmerForMonth(year: number, month: number, q: Db | Tx = db): Promise<boolean> {
  return (await kleinunternehmerHistory(q))(lastDayOfMonth(year, month));
}

/** Kleinunternehmer am Ende eines Jahres: dann für das ganze Jahr (einschalten geht nur vor der ersten Buchung) */
export async function kleinunternehmerForYear(year: number): Promise<boolean> {
  return (await kleinunternehmerHistory())(kalenderjahrZeitraum(year).bis);
}

/**
 * Für das Feld „Regelbesteuerung ab“ in den Firmendaten (#2772): ob es je den Kleinunternehmer gab (dann lässt sich der
 * Tag des Wechsels angeben oder berichtigen), der Vorschlag 1. Januar und heute als spätester Tag.
 */
export async function regelbesteuerungAngaben(heute: string): Promise<{ warKleinunternehmer: boolean; vorschlag: string; heute: string }> {
  const verlauf = kleinunternehmerVerlauf(await kleinunternehmerStand());
  return { warKleinunternehmer: verlauf.some((a) => a.value), vorschlag: kalenderjahrZeitraum(kalenderjahr(heute)).von, heute };
}
