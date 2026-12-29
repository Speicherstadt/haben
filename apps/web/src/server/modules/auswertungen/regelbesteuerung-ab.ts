import { abweichendeZeitraeume, type KleinunternehmerStand, kleinunternehmerVerlauf, letztesEinschalten, vortag } from "@haben/core";
import { sql } from "drizzle-orm";
import { formatDate } from "../../../lib/format.ts";
import type { Tx } from "../../db/index.ts";
import { type Company, kleinunternehmerStand } from "../stammdaten/index.ts";

/*
 * Der Wechseltag (#2772) deutet den bisherigen Stand rückwirkend um. Was ihn sperrt, prüfen App und Trigger
 * gemeinsam in haben_regelbesteuerung_festgehalten, einschließlich der Ausnahme für vollständige Stornopaare
 * ab dem früheren Wechseltag (#2842). Die App ermittelt aus dem Verlauf auch die betroffenen Zeiträume davor
 * und nennt dann, wenn möglich, den frühesten freien Tag. Ohne früheren Kleinunternehmer gilt ohneKleinunternehmerProblem.
 */

type Bisher = Pick<Company, "kleinunternehmer" | "regelbesteuerungAb">;

function tagDanach(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

function festgehalten(tx: Tx, von: string | null, bis: string | null = null, nurSteuerlich = false) {
  return tx.execute<{ datum: string; art: string }>(sql`select datum::text, art from haben_regelbesteuerung_festgehalten(${von}, ${bis}, ${nurSteuerlich})`);
}

/**
 * Gebuchter Beleg mit Steuer, aber ohne Vorsteuer, über eine Leistung von `von` bis `bis`: Gälte dort die Regelbesteuerung,
 * stünde ihm der Abzug zu (Abschn. 15.1 Abs. 5 UStAE), auch wenn er erst danach gebucht ist. Prüft nur die App, nicht der
 * Trigger. Vorsichtig sperrt auch mit, was ohnehin keinen Abzug hätte: von Hand 0 %, Geschenke, Firma ohne Vorsteuerabzug.
 */
async function belegOhneVorsteuer(tx: Tx, von: string, bis: string) {
  const [beleg] = await tx.execute<{ datum: string }>(sql`select max(coalesce(d.service_to, d.service_from, d.document_date))::text as datum
    from documents d
    where d.status = 'gebucht' and not d.vorsteuer_abzug
      and coalesce(d.service_to, d.service_from, d.document_date) between ${von} and ${bis}
      and exists (select from document_amounts a where a.document_id = d.id and a.tax <> 0)
      and not exists (select from document_cancellations c where c.document_id = d.id)`);
  return beleg?.datum ? { datum: beleg.datum, art: "ein gebuchter Beleg ohne Vorsteuer" } : undefined;
}

/**
 * Nie Kleinunternehmer (#3540): Vor dem Wechsel gilt durch den Tag der Kleinunternehmer (§ 19 UStG), ab ihm wie bisher die
 * Regelbesteuerung. Geprüft werden deshalb nur die Tage, deren Stand sich ändert. Was zum Kleinunternehmer wird, sperrt
 * nur, wenn es dann anders aussähe; was zur Regelbesteuerung wird, sperrt ganz.
 */
async function ohneKleinunternehmerProblem(tx: Tx, alt: KleinunternehmerStand, bisher: Bisher, ab: string): Promise<string | null> {
  const wechsel = bisher.regelbesteuerungAb ?? alt.aenderungen.findLast((a) => a.ab)?.date ?? null;
  if (wechsel !== null && ab < wechsel) {
    const [gebucht] = await festgehalten(tx, ab, vortag(wechsel));
    const davor = gebucht ?? (await belegOhneVorsteuer(tx, ab, vortag(wechsel)));
    return davor
      ? `Regelbesteuerung ab: Am ${formatDate(davor.datum)} ist unter dem bisherigen Stand schon ${davor.art} festgehalten. Der ${formatDate(wechsel)} lässt sich deshalb nicht mehr nach vorn verschieben.`
      : null;
  }
  const [davor] = await festgehalten(tx, wechsel, vortag(ab), true);
  return davor
    ? `Regelbesteuerung ab: Vor dem ${formatDate(ab)} galt bisher die Regelbesteuerung, und am ${formatDate(davor.datum)} ist darunter schon ${davor.art} festgehalten. Als Kleinunternehmer lässt sich diese Zeit nicht mehr eintragen.`
    : null;
}

// Der Tag nach der letzten offenen Buchung kann ein Stornopaar trennen (#2842).
// Jedes dann allein stehende Storno verschiebt den Vorschlag mindestens einen Tag weiter.
async function ersterFreierTag(tx: Tx, gesperrtBis: string, spaetestens: string): Promise<string | null> {
  const tag = tagDanach(gesperrtBis);
  if (tag > spaetestens) return null;
  const [eintrag] = await festgehalten(tx, tag);
  return eintrag ? ersterFreierTag(tx, eintrag.datum, spaetestens) : tag;
}

/** Warum der Tag nicht geht, mit dem frühesten möglichen, wo es einen gibt; null = frei */
export async function regelbesteuerungAbProblem(tx: Tx, bisher: Bisher, ab: string | null, today: string): Promise<string | null> {
  if (ab === null || (!bisher.kleinunternehmer && ab === bisher.regelbesteuerungAb)) return null;
  if (ab > today) return `Regelbesteuerung ab: Der ${formatDate(ab)} liegt in der Zukunft.`;
  // Unter der Sperre der Hash-Kette, die auch jede Buchung nimmt: Sonst sähe die Prüfung eine gleichzeitige Buchung nicht,
  // und erst die Datenbank lehnte ab, ohne den frühesten möglichen Tag zu nennen
  await tx.execute(sql`select haben_lock_audit_chain()`);
  const alt = await kleinunternehmerStand(tx);
  if (!bisher.kleinunternehmer && !alt.aenderungen.some((a) => a.value)) return ohneKleinunternehmerProblem(tx, alt, bisher, ab);
  const eingeschaltet = letztesEinschalten(alt);
  // Ohne eingetragenen Tag zählt die damalige Umstellung. Ab dem früheren der beiden Tage
  // müssen Original und Storno vollständig im geprüften Zeitraum liegen.
  const alterTag = bisher.kleinunternehmer ? null : (bisher.regelbesteuerungAb ?? kleinunternehmerVerlauf(alt).at(-1)?.von ?? null);
  const hinweis = async (gesperrtBis: string, beimAusschalten: string) => {
    const fruehestens = await ersterFreierTag(tx, gesperrtBis, alterTag ?? today);
    if (fruehestens) return `Frühestens möglich ist der ${formatDate(fruehestens)}.`;
    return bisher.kleinunternehmer ? beimAusschalten : "Der Tag lässt sich nicht mehr ändern.";
  };
  if (eingeschaltet !== null && ab <= eingeschaltet) {
    const dann = await hinweis(eingeschaltet, "Ohne Angabe gilt die Regelbesteuerung ab heute.");
    return `Regelbesteuerung ab: Der ${formatDate(ab)} liegt nicht nach dem letzten Wechsel zum Kleinunternehmer am ${formatDate(eingeschaltet)}. ${dann}`;
  }
  const von = alterTag !== null && alterTag < ab ? alterTag : ab;
  const [danach] = await festgehalten(tx, von);
  if (danach) {
    const wann = `Am ${formatDate(danach.datum)} ist unter dem bisherigen Stand schon ${danach.art} festgehalten.`;
    if (von !== ab) return `Regelbesteuerung ab: ${wann} Der ${formatDate(alterTag!)} lässt sich deshalb nicht mehr nach hinten verschieben.`;
    const dann = await hinweis(danach.datum, "Ein früherer Tag als heute geht nicht mehr; ohne Angabe gilt die Regelbesteuerung ab heute.");
    return `Regelbesteuerung ab: ${wann} ${dann}`;
  }
  const neu: KleinunternehmerStand = { aenderungen: [...alt.aenderungen, { date: ab, value: false, ab: true }], aktuell: false };
  for (const zeitraum of abweichendeZeitraeume(alt, neu)) {
    if (zeitraum.von !== null && zeitraum.von >= von) continue;
    // Ab `von` ist nichts festgehalten (oben), der Zeitraum braucht also kein Ende davor
    const [davor] = await festgehalten(tx, zeitraum.von, zeitraum.bis);
    if (davor) {
      return `Regelbesteuerung ab: Vor dem ${formatDate(ab)} galt bisher die Regelbesteuerung, und am ${formatDate(davor.datum)} ist darunter schon ${davor.art} festgehalten. Als Kleinunternehmer lässt sich diese Zeit nicht mehr eintragen.`;
    }
  }
  return null;
}
