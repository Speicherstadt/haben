import { abweichendeZeitraeume, type KleinunternehmerStand, letztesEinschalten } from "@haben/core";
import { sql } from "drizzle-orm";
import { formatDate } from "../../../lib/format.ts";
import type { Tx } from "../../db/index.ts";
import { type Company, kleinunternehmerStand } from "../stammdaten/index.ts";

/*
 * Regelbesteuerung ab (#2772): der Tag, ab dem nach dem Kleinunternehmer die Regelbesteuerung gilt. Er deutet den Stand
 * rückwirkend um und darf deshalb nichts treffen, was unter dem bisherigen Stand schon festgehalten ist: eine Buchung, eine
 * festgeschriebene Rechnung (Rechnungs- oder Leistungsdatum) oder eine gesendete Voranmeldung, und er liegt nicht in der
 * Zukunft. Dasselbe sperrt auch die Datenbank (drizzle/0457, haben_check_company_settings), für die Tage vor dem Wechsel mit einer
 * Obermenge. Hier genau aus dem Verlauf (abweichendeZeitraeume), etwa wenn jemand bei bisher immer Regelbesteuerung
 * angibt, vorher Kleinunternehmer gewesen zu sein, und mit dem frühesten möglichen Tag in der Meldung.
 */

type Bisher = Pick<Company, "kleinunternehmer" | "regelbesteuerungAb">;

interface Festgehalten {
  datum: string;
  art: string;
}

/** Das Späteste, was zwischen `von` und `bis` (einschließlich, null = offen) festgehalten ist */
async function festgehalten(tx: Tx, von: string | null, bis: string | null): Promise<Festgehalten | null> {
  const a = von ?? "0001-01-01";
  const b = bis ?? "9999-12-31";
  const rows = await tx.execute<{ datum: string; art: string }>(sql`
    select datum::text as datum, art from (
      select max(date) as datum, 'eine Buchung' as art from journal_entries where date between ${a} and ${b}
      union all
      select max(greatest(issue_date, coalesce(service_to, service_date, issue_date))), 'eine festgeschriebene Rechnung'
        from invoices where status = 'final'
          and greatest(issue_date, coalesce(service_to, service_date, issue_date)) >= ${a}
          and least(issue_date, coalesce(service_from, service_date, issue_date)) <= ${b}
      union all
      select max(ende), 'eine gesendete Voranmeldung' from (
        select make_date(year, case when month > 40 then (month - 40) * 3 - 2 else month end, 1) as anfang,
          (make_date(year, case when month > 40 then (month - 40) * 3 else month end, 1) + interval '1 month' - interval '1 day')::date as ende
        from vat_returns where status = 'sent'
      ) v where ende >= ${a} and anfang <= ${b}
    ) x where datum is not null order by datum desc limit 1`);
  return rows[0] ?? null;
}

function tagDanach(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** Warum der Tag nicht geht, mit dem frühesten möglichen, wo es einen gibt; null = frei */
export async function regelbesteuerungAbProblem(tx: Tx, bisher: Bisher, ab: string | null, today: string): Promise<string | null> {
  if (ab === null || (!bisher.kleinunternehmer && ab === bisher.regelbesteuerungAb)) return null;
  if (ab > today) return `Regelbesteuerung ab: Der ${formatDate(ab)} liegt in der Zukunft.`;
  // Unter der Sperre der Hash-Kette, die auch jede Buchung nimmt: Sonst sähe die Prüfung eine gleichzeitige Buchung nicht,
  // und erst die Datenbank lehnte ab, ohne den frühesten möglichen Tag zu nennen (drizzle/0457)
  await tx.execute(sql`select haben_lock_audit_chain()`);
  const alt = await kleinunternehmerStand(tx);
  const eingeschaltet = letztesEinschalten(alt);
  if (eingeschaltet !== null && ab <= eingeschaltet) {
    const fruehestens = tagDanach(eingeschaltet);
    const dann = fruehestens <= today ? `Frühestens möglich ist der ${formatDate(fruehestens)}.` : "Ohne Angabe gilt die Regelbesteuerung ab heute.";
    return `Regelbesteuerung ab: Der ${formatDate(ab)} liegt nicht nach dem letzten Wechsel zum Kleinunternehmer am ${formatDate(eingeschaltet)}. ${dann}`;
  }
  const alterTag = bisher.kleinunternehmer ? null : bisher.regelbesteuerungAb;
  const von = alterTag !== null && alterTag < ab ? alterTag : ab;
  const danach = await festgehalten(tx, von, null);
  if (danach) {
    const wann = `Am ${formatDate(danach.datum)} ist unter dem bisherigen Stand schon ${danach.art} festgehalten.`;
    if (von !== ab) return `Regelbesteuerung ab: ${wann} Der ${formatDate(alterTag!)} lässt sich deshalb nicht mehr nach hinten verschieben.`;
    const fruehestens = tagDanach(danach.datum);
    if (fruehestens <= today) return `Regelbesteuerung ab: ${wann} Frühestens möglich ist der ${formatDate(fruehestens)}.`;
    return bisher.kleinunternehmer
      ? `Regelbesteuerung ab: ${wann} Ein früherer Tag als heute geht nicht mehr; ohne Angabe gilt die Regelbesteuerung ab heute.`
      : `Regelbesteuerung ab: ${wann} Der Tag lässt sich nicht mehr ändern.`;
  }
  const neu: KleinunternehmerStand = { aenderungen: [...alt.aenderungen, { date: ab, value: false, ab: true }], aktuell: false };
  for (const zeitraum of abweichendeZeitraeume(alt, neu)) {
    if (zeitraum.von !== null && zeitraum.von >= von) continue;
    // Ab `von` ist nichts festgehalten (oben), der Zeitraum braucht also kein Ende davor
    const davor = await festgehalten(tx, zeitraum.von, zeitraum.bis);
    if (davor) {
      return `Regelbesteuerung ab: Vor dem ${formatDate(ab)} galt bisher die Regelbesteuerung, und am ${formatDate(davor.datum)} ist darunter schon ${davor.art} festgehalten. Als Kleinunternehmer lässt sich diese Zeit nicht mehr eintragen.`;
    }
  }
  return null;
}
