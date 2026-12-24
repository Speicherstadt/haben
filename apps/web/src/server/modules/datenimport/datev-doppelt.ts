import { and, eq, inArray, or, sql } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import { postenSchluessel, uebernommenePosten } from "../archiv/index.ts";
import { eroeffneteAnlagen } from "../buchhaltung/index.ts";
import { istForderungskonto, istOffenerPostenKonto, type Kontenrahmen } from "@haben/core";
import { buchungName, nennen } from "./datev-name.ts";
import { importPayloadHash } from "./external-import.ts";
import type { ExternalJournal } from "./external-schema.ts";
import { ExternalImportError } from "./external-validation.ts";

/* Was ein DATEV-Stapel nicht buchen darf, weil es unter anderem Namen schon im Journal steht */

const ohneJahr = (externalId: string) => externalId.replace(/^\d{4}\//, "");
/** Kennung aus der Zeile: Sie bezeichnet nur eine Stelle in einer Datei, keine Buchung */
const NUR_ZEILE = /\/zeile-\d+$/;

type Buchung = Pick<ExternalJournal, "externalId" | "date" | "description" | "lines" | "evidence">;

const zeilen = (e: Buchung) => e.lines.map((z) => [z.account, z.debit, z.credit]);
const nachKennung = (e: Buchung) => importPayloadHash([ohneJahr(e.externalId), e.date, zeilen(e)]);
/** Im JSON-Eingang ist der Herkunftsnachweis frei, das Feld kann alles sein */
function belegfeld1(e: Buchung): string {
  const feld = (e.evidence as { datev?: { belegfeld1?: unknown } } | undefined)?.datev?.belegfeld1;
  return typeof feld === "string" ? feld.trim() : "";
}
/** Ohne Buchungstext steht dort ein Ersatz mit der Kennung oder Zeile */
const text = (e: Buchung) => (e.description === `Buchung ${e.externalId}` || /^Buchung aus Zeile \d+$/.test(e.description) ? "" : e.description);
const nachInhalt = (e: Buchung) =>
  importPayloadHash([
    e.date,
    zeilen(e)
      .map((z) => JSON.stringify(z))
      .sort(),
    belegfeld1(e),
    text(e),
  ]);

/**
 * Dieselbe Buchung unter anderem Namen stünde sonst zweimal im Journal. Zwei Wege, sie zu erkennen, beide ohne Beleglink und
 * Fall des § 13b, die sich unterscheiden können:
 * - Gleiche Nummer, Tag und Zeilen: andere Quelle (`--quelle` ist frei wählbar) oder ein anderes Jahr in der Kennung, wenn bei
 *   abweichendem Wirtschaftsjahr ein Teilzeitraum erst im folgenden Kalenderjahr beginnt.
 * - Gleicher Inhalt samt Belegfeld 1 und Text, wenn eine der Kennungen nur die Zeile nennt oder die Quelle wechselt. Steht die
 *   gebuchte Buchung selbst im Paket, ist die gleiche neue eine zweite echte, etwa zweimal dieselbe Gebühr an einem Tag.
 */
export async function schonGebuchteAblehnen(tx: Tx, source: string, paket: readonly ExternalJournal[], neu: readonly ExternalJournal[]): Promise<void> {
  if (neu.length === 0) return;
  const x = schema.externalImports;
  const gebucht = await tx
    .select({ source: x.source, externalId: x.externalId, payload: x.payload })
    .from(x)
    .where(
      and(
        eq(x.kind, "journal"),
        or(
          inArray(sql`regexp_replace(${x.externalId}, '^[0-9]{4}/', '')`, [...new Set(neu.map((e) => ohneJahr(e.externalId)))]),
          inArray(sql`${x.payload}->>'date'`, [...new Set(neu.map((e) => e.date))]),
        ),
      ),
    );
  const imPaket = new Set(paket.map((e) => e.externalId));
  const kennungen = new Set(neu.map(nachKennung));
  const inhalte = new Map<string, boolean>();
  for (const e of neu) inhalte.set(nachInhalt(e), (inhalte.get(nachInhalt(e)) ?? false) || NUR_ZEILE.test(e.externalId));
  const doppelt = gebucht.filter((r) => {
    const alt = r.payload as unknown as ExternalJournal;
    if (kennungen.has(nachKennung(alt))) return true;
    if (r.source === source && imPaket.has(r.externalId)) return false;
    const neueNurZeile = inhalte.get(nachInhalt(alt));
    return neueNurZeile !== undefined && (r.source !== source || neueNurZeile || NUR_ZEILE.test(r.externalId));
  });
  if (doppelt.length === 0) return;
  const andere = doppelt.find((r) => r.source !== source);
  const liste = nennen(doppelt.map((r) => buchungName(r.payload as unknown as ExternalJournal)));
  if (andere)
    throw new ExternalImportError(
      `Diese Buchungen stehen schon unter der Quelle „${andere.source}“ im Journal: ${liste}. Ein zweites Mal gebucht, zählten sie doppelt.`,
    );
  const nurInhalt = doppelt.every((r) => !kennungen.has(nachKennung(r.payload as unknown as ExternalJournal)));
  throw new ExternalImportError(
    nurInhalt
      ? `Buchungen mit gleichem Datum, Betrag, Beleg und Text und gleichen Konten stehen schon aus einem anderen Stapel im Journal: ${liste}. Haben bucht sie nicht noch einmal. Ist es doch ein zweiter Vorgang, erfasse ihn als manuelle Buchung.`
      : `Diese Buchungen stehen schon mit einem anderen Jahr in der Kennung im Journal: ${liste}. Ein zweites Mal gebucht, zählten sie doppelt. Exportiere ab dem Beginn des Wirtschaftsjahres oder nur den Zeitraum, der noch fehlt.`,
  );
}

/** Ein übernommener offener Posten steht schon als Forderung oder Verbindlichkeit im Journal (datev-posten.ts im Archiv) */
export async function uebernommeneAblehnen(tx: Tx, kontenrahmen: Kontenrahmen, neu: readonly ExternalJournal[]): Promise<void> {
  const gebucht = new Set(
    neu.flatMap((e) =>
      e.lines
        .filter((z) => istOffenerPostenKonto(kontenrahmen, z.account))
        .map((z) => postenSchluessel({ date: e.date, direction: istForderungskonto(kontenrahmen, z.account) ? "einnahme" : "ausgabe" })),
    ),
  );
  if (gebucht.size === 0) return;
  const doppelt = (await uebernommenePosten(tx)).filter((p) => gebucht.has(postenSchluessel(p)));
  if (doppelt.length === 0) return;
  throw new ExternalImportError(
    `Offene Posten aus diesen Jahren sind schon einzeln übernommen: ${nennen(doppelt.map((p) => p.number || `Beleg vom ${p.date}`))}. Mit dem Stapel stünden sie doppelt in Forderungen oder Verbindlichkeiten. Lass diese Jahre im Archiv.`,
  );
}

/** Eine übernommene Anlage steht seit ihrer ersten AfA mit dem Restbuchwert gegen 9000 im Journal; ihr Kauf verdoppelte den Bestand */
export async function eroeffneteAnlagenAblehnen(tx: Tx, neu: readonly ExternalJournal[]): Promise<void> {
  const kaeufe = new Set(neu.flatMap((e) => e.lines.filter((z) => z.debit > 0).map((z) => `${e.date}|${z.account}`)));
  const doppelt = (await eroeffneteAnlagen(tx)).filter((a) => kaeufe.has(`${a.acquisitionDate}|${a.account}`));
  if (doppelt.length === 0) return;
  throw new ExternalImportError(
    `Anlagen aus diesen Jahren sind in Haben schon mit dem Restbuchwert eröffnet: ${nennen(doppelt.map((a) => a.name))}. Mit dem Stapel stünden sie doppelt auf dem Anlagekonto. Lass diese Jahre im Archiv.`,
  );
}
