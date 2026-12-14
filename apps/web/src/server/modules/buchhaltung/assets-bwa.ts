import { nutztHandelsplan, type BwaAnlagenJahr } from "@haben/core";
import { asc } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { withdrawalForYear } from "./asset-entnahme.ts";
import { bookedYears, kleinunternehmerInYear, privateUseForYear, scheduleOf } from "./assets.ts";
import { iabHerabsetzungen } from "./iab.ts";

/*
 * Das Anlagenverzeichnis für die BWA (#1635): je Anlage und Jahr der Plan, ob gebucht ist, Privatnutzung und Entnahme.
 * Verteilt wird in @haben/core (bwa-afa.ts). Wie beim Buchen und in der EÜR rechnet das Einzelunternehmen steuerlich
 * (Sonder-AfA, IAB-Herabsetzung), GmbH und UG handelsrechtlich.
 */

export async function anlagenFuerBwa(jahre: readonly number[], q: Db | Tx = db): Promise<BwaAnlagenJahr[]> {
  const assets = await q.select().from(schema.assets).orderBy(asc(schema.assets.acquisitionDate), asc(schema.assets.name));
  if (assets.length === 0) return [];
  const ids = assets.map((a) => a.id);
  const gebucht = await bookedYears(ids, q);
  const tax = !nutztHandelsplan((await loadCompany(q)).rechtsform);
  const minderungen = tax ? await iabHerabsetzungen(ids, q) : new Map<string, number>();
  const ergebnis: BwaAnlagenJahr[] = [];
  for (const jahr of jahre) {
    const kleinunternehmer = await kleinunternehmerInYear(jahr, q);
    for (const asset of assets) {
      const row = scheduleOf(asset, jahr, tax, minderungen.get(asset.id)).find((r) => r.year === jahr);
      const ohne = scheduleOf(asset, jahr, tax).find((r) => r.year === jahr);
      const privat = privateUseForYear(asset, jahr, kleinunternehmer);
      const entnahme = withdrawalForYear(asset, jahr, kleinunternehmer);
      const istGebucht = gebucht.get(asset.id)?.includes(jahr) ?? false;
      ergebnis.push({
        id: asset.id,
        name: asset.name,
        kind: asset.kind,
        method: asset.method,
        acquisitionDate: asset.acquisitionDate,
        openingDate: asset.openingDate,
        disposalDate: asset.disposalDate,
        usefulLifeMonths: asset.usefulLifeMonths,
        jahr,
        gebucht: istGebucht,
        afa: row?.depreciation ?? 0,
        afaOhneHerabsetzung: ohne?.depreciation ?? 0,
        sonderAfa: row?.specialDepreciation ?? 0,
        restbuchwert: row?.disposal ?? 0,
        privatnutzung: (privat?.months ?? []).map((monat, i) => ({ monat, entnahme: privat!.byMonth[i]!.withdrawal, ust: privat!.byMonth[i]!.vat })),
        entnahme: entnahme ? { wert: entnahme.value, ust: entnahme.umsatz.vat } : null,
      });
    }
  }
  return ergebnis;
}
