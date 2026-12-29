// Was der Plan aus Anzahlung, Leistung und Korrektur an einem vertippten Tag zurücknimmt (altbuchung.ts)
import { advanceBalanceDifference, type AdvanceBalanceChange, type AdvanceVatChange, type BasisPoints, type Kontenrahmen, type TaxShare } from "@haben/core";
import type { schema, Db, Tx } from "../../db/index.ts";
import { gebuchteAbgrenzung, gebuchteSteueranteile, umbuchungstage } from "./advance-vat-gebucht.ts";
import { istAlttag, tagDerMinderung } from "./altbuchung.ts";

type Invoice = typeof schema.invoices.$inferSelect;

/** Der Teil von `betrag`, der sich mit `stand` aufhebt */
const aufhebend = (betrag: number, stand: number) => (betrag * stand < 0 ? Math.sign(betrag) * Math.min(Math.abs(betrag), Math.abs(stand)) : 0);

interface Stand {
  richtig: number;
  alt: number;
}

/**
 * Wie viel einer Änderung in einem richtigen Jahr an den Alttag gehört: Sie nimmt zuerst zurück, was in richtigen Jahren steht,
 * und erst dann, was am Alttag steht. `gebucht` ist, was an ihrem Tag schon im Journal steht; das bleibt dort.
 */
function wandert(stand: Stand, betrag: number, gebucht: number): number {
  const offen = betrag - aufhebend(betrag, -gebucht);
  const amAlttag = aufhebend(offen - aufhebend(offen, stand.richtig), stand.alt);
  stand.richtig += betrag - amAlttag;
  stand.alt += amAlttag;
  return amAlttag;
}

const summe = (changes: readonly AdvanceVatChange[], date: string, rate: BasisPoints, feld: "base" | "tax") =>
  changes.flatMap((change) => (change.date === date ? change.shares : [])).reduce((s, share) => (share.rate === rate ? s + share[feld] : s), 0);

/** Steuer und Meldebasis des Plans: Was eine Minderung vom Alttag zurücknimmt, nimmt sie dort zurück */
export async function steuerAmAlttag<T extends AdvanceVatChange>(q: Db | Tx, original: Invoice, changes: T[]): Promise<T[]> {
  if (!changes.some(({ date }) => istAlttag(date))) return changes;
  const gebucht = await gebuchteSteueranteile(original, q);
  const staende = new Map<string, Stand>();
  const stand = (rate: BasisPoints, feld: "base" | "tax") => {
    const key = `${rate} ${feld}`;
    const neu = staende.get(key) ?? { richtig: 0, alt: 0 };
    staende.set(key, neu);
    return neu;
  };
  const alttage: string[] = [];
  return changes
    .toSorted((a, b) => a.date.localeCompare(b.date))
    .flatMap((change) => {
      if (istAlttag(change.date)) {
        alttage.push(change.date);
        for (const { rate, base, tax } of change.shares) {
          stand(rate, "base").alt += base;
          stand(rate, "tax").alt += tax;
        }
        return [change];
      }
      const alttag = alttage.at(-1);
      if (!alttag) return [change];
      const dort: TaxShare[] = change.shares.map(({ rate, base, tax }) => ({
        rate,
        base: wandert(stand(rate, "base"), base, summe(gebucht, change.date, rate, "base")),
        tax: wandert(stand(rate, "tax"), tax, summe(gebucht, change.date, rate, "tax")),
      }));
      const hier = change.shares.map((share, i) => ({ ...share, base: share.base - dort[i]!.base, tax: share.tax - dort[i]!.tax }));
      return [
        { ...change, date: alttag, shares: dort },
        { ...change, shares: hier },
      ]
        .map((teil) => ({ ...teil, shares: teil.shares.filter(({ base, tax }) => base || tax) }))
        .filter(({ shares }) => shares.length);
    })
    .toSorted((a, b) => a.date.localeCompare(b.date));
}

/**
 * Erlöse und Abgrenzung der Bilanz: Storno und Korrektur nehmen zurück, was mit der Leistung am Alttag gebucht wurde, also dort.
 * Was an ihrem Tag schon im Journal steht, bleibt.
 */
export async function abgrenzungAmAlttag(
  q: Db | Tx,
  original: Invoice,
  nach: Kontenrahmen,
  korrekturen: readonly Pick<Invoice, "issueDate">[],
  changes: AdvanceBalanceChange[],
): Promise<AdvanceBalanceChange[]> {
  const alttag = changes.map(({ date }) => date).find(istAlttag);
  if (!alttag) return changes;
  const tage = new Set(korrekturen.map(({ issueDate }) => issueDate).filter((tag) => tag > alttag && !istAlttag(tag)));
  const betroffen = changes.filter(({ date }) => tage.has(date));
  const gebucht = betroffen.length ? await gebuchteAbgrenzung(original, nach, q) : null;
  if (!gebucht) return changes;
  const bleibt = gebucht.filter(({ date }) => tage.has(date));
  const dort = advanceBalanceDifference(bleibt, betroffen).map((change) => ({ ...change, date: alttag }));
  return advanceBalanceDifference([], [...changes.filter(({ date }) => !tage.has(date)), ...bleibt, ...dort]);
}

type OffenerBeleg = Pick<Invoice, "id" | "correctsId" | "kind" | "issueDate"> & { performanceDate: string };

/**
 * Die Belege der offenen Posten; Storno und Korrektur mindern die Forderung am Alttag (`effectiveDate`), wenn die Leistung dort
 * steht. Sonst wiche der Bestand jedes Monats dazwischen vom Journal ab. Die Leistung einer Anzahlung steht an der
 * Schlussrechnung, die sie abzieht (`abzuege`).
 */
export async function belegeAmAlttag<T extends OffenerBeleg>(
  q: Db | Tx,
  belege: T[],
  abzuege: readonly { invoiceId: string; advanceId: string | null }[],
): Promise<(T & { effectiveDate?: string })[]> {
  const jeId = new Map(belege.map((beleg) => [beleg.id, beleg]));
  const anfang = (beleg: T): T => {
    const davor = beleg.kind !== "rechnung" && beleg.correctsId ? jeId.get(beleg.correctsId) : undefined;
    return davor ? anfang(davor) : beleg;
  };
  const result: (T & { effectiveDate?: string })[] = [];
  for (const beleg of belege) {
    const original = anfang(beleg);
    const schlusstage = abzuege.flatMap(({ invoiceId, advanceId }) => (advanceId === original.id ? (jeId.get(invoiceId)?.performanceDate ?? []) : []));
    const alttag = schlusstage.find(istAlttag) ?? original.performanceDate;
    if (original === beleg || !istAlttag(alttag) || alttag > beleg.issueDate) {
      result.push(beleg);
      continue;
    }
    const abgegrenzt = await umbuchungstage(original, "bilanz", q);
    result.push(abgegrenzt.has(beleg.issueDate) ? beleg : { ...beleg, effectiveDate: await tagDerMinderung(q, beleg, alttag) });
  }
  return result;
}
