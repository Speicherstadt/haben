import { kalenderjahrZeitraum, type AdvanceVatChange } from "@haben/core";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { datumGesperrt } from "../buchhaltung/index.ts";
import { advanceVatPlans, gebuchteSteueranteile, hatVerrechnung } from "../rechnungen/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import type { VorgangZeile } from "./abgleich-vorgang.ts";

/*
 * Vorgang gegen Buchung für Rechnungen mit Verrechnung (#3820): je Steuersatz und Monat die Umsatzsteuer der gebuchten
 * Steuerumbuchungen (gebuchteSteueranteile) gegen die Änderungen, die der Anzahlungsplan (advanceVatPlans) heute rechnet und
 * die die Voranmeldung erläutert. Geschuldete Steuer ist positiv, wie in der Voranmeldung.
 */

const SAETZE = [1900, 700] as const;

const jeMonat = (changes: readonly AdvanceVatChange[], satz: number) => {
  const monate = new Map<string, number>();
  for (const { date, shares } of changes)
    for (const share of shares) if (share.rate === satz) monate.set(date.slice(0, 7), (monate.get(date.slice(0, 7)) ?? 0) + share.tax);
  return monate;
};

const summe = (monate: ReadonlyMap<string, number>) => [...monate.values()].reduce((n, steuer) => n + steuer, 0);

export async function verrechneteSteuerumbuchungen(year: number, q: Db | Tx): Promise<VorgangZeile[]> {
  const [verrechnung] = await q.select({ id: schema.invoiceSettlements.id }).from(schema.invoiceSettlements).limit(1);
  if (!verrechnung) return [];
  const { von, bis } = kalenderjahrZeitraum(year);
  const books = await loadCompany(q);
  const zeilen: VorgangZeile[] = [];
  for (const { original, postingChanges } of await advanceVatPlans(q, year)) {
    if (!(await hatVerrechnung(original, q))) continue;
    const gebucht = await gebuchteSteueranteile(original, q);
    for (const satz of SAETZE) {
      const journal = jeMonat(gebucht, satz);
      const vorgang = jeMonat(postingChanges, satz);
      const abweichend = [...new Set([...journal.keys(), ...vorgang.keys()])].sort().filter((monat) => (journal.get(monat) ?? 0) !== (vorgang.get(monat) ?? 0));
      // Was in einem gesperrten Jahr steht, berichtigt Haben im offenen (nochZuBuchen in advance-vat.ts): Danach weichen
      // beide Monate ab, zusammen stimmen sie.
      const nachgebucht = abweichend[0] !== undefined && summe(journal) === summe(vorgang) && (await datumGesperrt(q, books, `${abweichend[0]}-01`)) !== null;
      if (nachgebucht) continue;
      for (const monat of abweichend) {
        if (monat < von.slice(0, 7) || monat > bis.slice(0, 7)) continue;
        zeilen.push({
          zeitraum: monat,
          posten: `Rechnung ${original.number ?? "ohne Nummer"}: Umsatzsteuer ${satz / 100} % aus der Steuerumbuchung`,
          schluessel: `rechnung:${original.id}:ust:${monat}:${satz}`,
          journal: journal.get(monat) ?? 0,
          vorgang: vorgang.get(monat) ?? 0,
        });
      }
    }
  }
  return zeilen;
}
