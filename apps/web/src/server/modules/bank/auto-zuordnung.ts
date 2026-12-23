// Ohne Klick zuordnen, je Konto einschaltbar: eindeutige Zahlungseingänge zu Ausgangsrechnungen, PayPal-Gebühren (auto-gebuehren.ts)

import { AMAZON_FREMDWAEHRUNGEN, eindeutigeRechnungszahlung, type OpenItem, suggestMatches } from "@haben/core";
import { INTERNAL_PROVIDERS } from "@haben/import";
import { and, eq, isNull, notInArray, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { formatDate } from "../../../lib/format.ts";
import { db, schema } from "../../db/index.ts";
import { periodReported } from "../buchhaltung/index.ts";
import { ownAccounts } from "./accounts.ts";
import { gebuehrenBuchen } from "./auto-gebuehren.ts";
import type { AutoLauf, Meldung } from "./auto-meldungen.ts";
import { AUTO_ZUORDNUNG_ACTOR } from "./auto-zuordnung-kennzeichen.ts";
import { ohneZurueckgeholte, type ZahlungZurRechnung, zahlungenZu } from "./auto-zuordnung-rueckbuchung.ts";
import { bestaetigeVorschlaege, type NurWenn } from "./bestaetigen.ts";
import { openItems } from "./offene-posten.ts";
import { listenGrenze, listTransactions, UMSATZ_LISTENLIMIT } from "./transaction-list.ts";
import { mitHinweisen } from "./umsatzauswahl.ts";

export { AUTO_ZUORDNUNG_ACTOR };

/**
 * Die IDs als ein Array-Parameter statt als Liste: Alle offenen Eingänge können mehr sein, als der Treiber Parameter je
 * Abfrage nimmt (65 533), wie in rechnungen/zahlungsstand.ts
 */
const unter = (spalte: AnyPgColumn, ids: readonly string[]): SQL => sql`${spalte} = any(${sql.param([...ids])}::uuid[])`;

/** Was die Prüfung vom Umsatz und seinem Konto braucht, die Liste der Umsätze aber nicht führt; es ändert sich nie */
interface Merkmale {
  currency: string;
  /** Am Zahlungsdienstleister reicht die Bestellnummer: Seine Umsätze nennen die Bestellung statt der Rechnung (#3714) */
  bestellnummerReicht: boolean;
}

/**
 * Die Prüfung der Automatik an einer Zeile der Liste, mit der Rechnung als Ergebnis: Bestätigbar wie von Hand
 * (`bestaetigungFuer`, beim Zahlungsdienstleister nur Zahlungen von Kunden) ist die Voraussetzung; dazu muss der Eingang
 * ganz offen sein und genau eine Rechnung treffen (`eindeutigeRechnungszahlung`).
 */
const eindeutigeRechnung =
  (merkmale: ReadonlyMap<string, Merkmale>) =>
  (zeile: Parameters<NurWenn>[0], items: OpenItem[]): OpenItem | null => {
    const vorschlag = zeile?.bestaetigung;
    if (!zeile || !vorschlag || !("input" in vorschlag) || vorschlag.input.kind !== "invoice") return null;
    if (zeile.amount <= 0 || zeile.open !== zeile.amount) return null;
    const merkmal = merkmale.get(zeile.id);
    if (!merkmal) return null;
    const { currency, bestellnummerReicht } = merkmal;
    const treffer = eindeutigeRechnungszahlung({ ...zeile, currency }, suggestMatches(zeile, items, items.length), { bestellnummerReicht });
    return treffer?.item.id === vorschlag.input.invoiceId ? treffer.item : null;
  };

/**
 * Merkmale je Umsatz. Ein Amazon-Konto in GBP, PLN oder SEK trägt schon umgerechnete Beträge in Euro (#2565); ob einer
 * davon eine Rechnung genau trifft, hängt am Monatskurs, deshalb zählt dort die Währung des Marktplatzes.
 */
async function merkmaleVon(ids: readonly string[]): Promise<Map<string, Merkmale>> {
  const t = schema.bankTransactions;
  const a = schema.bankAccounts;
  const rows = await db
    .select({ id: t.id, currency: t.currency, purpose: a.purpose, marketplace: a.marketplace })
    .from(t)
    .innerJoin(a, eq(a.id, t.bankAccountId))
    .where(unter(t.id, ids));
  return new Map(
    rows.map(({ id, currency, purpose, marketplace }) => [
      id,
      { currency: AMAZON_FREMDWAEHRUNGEN[marketplace ?? ""] ?? currency, bestellnummerReicht: purpose === "zahlungsdienstleister" },
    ]),
  );
}

/**
 * Konten mit eingeschalteter Automatik; ausgeschlossene Konten haben keinen Abgleich. Ein stillgelegtes Konto nimmt noch
 * den letzten Auszug an, seine Eingänge ordnet aber nur noch eine Person zu: Der letzte Tag liegt nie in der Zukunft
 * (konto-stilllegen.ts), die Automatik endet also mit dem Stilllegen.
 */
async function kontenMitAutomatik(): Promise<string[]> {
  const t = schema.bankAccounts;
  const rows = await db
    .select({ id: t.id })
    .from(t)
    .where(and(eq(t.autoAllocationEnabled, true), isNull(t.excludedAt), isNull(t.closedOn)));
  return rows.map((row) => row.id);
}

/**
 * Welche dieser Umsätze aus einer externen Quelle der REST-API kamen (externe-quellen.ts). Das Recht `bank:importieren`
 * liefert nur und bucht nichts; bucht die Automatik solche Umsätze, setzte jedes Token mit Nummer und Betrag einer Rechnung
 * sie auf bezahlt. Dazu zählt ein Umsatz, den eine Person nach einem Konflikt als weiteren übernommen hat
 * (import-konflikt.ts): Die Klärung legt ihn an, bestätigt aber keine Zuordnung. Die eigenen Abrufe von Haben
 * (`INTERNAL_PROVIDERS`) zählen nicht dazu. Eine Quelle liefert nur auf ihr eigenes Konto, das Konto steckt also im Umsatz.
 */
async function ausExternerQuelle(umsatzIds: readonly string[]): Promise<Set<string>> {
  const m = schema.importMovements;
  const q = schema.importSources;
  const r = schema.importResolutions;
  const extern = notInArray(q.provider, [...INTERNAL_PROVIDERS]);
  const [geliefert, uebernommen] = await Promise.all([
    db
      .selectDistinct({ id: m.transactionId })
      .from(m)
      .innerJoin(q, eq(q.id, m.sourceId))
      .where(and(unter(m.transactionId, umsatzIds), extern)),
    db
      .selectDistinct({ id: r.transactionId })
      .from(r)
      .innerJoin(schema.importConflicts, eq(schema.importConflicts.id, r.conflictId))
      .innerJoin(m, eq(m.id, schema.importConflicts.movementId))
      .innerJoin(q, eq(q.id, m.sourceId))
      .where(and(unter(r.transactionId, umsatzIds), extern)),
  ]);
  return new Set([...geliefert, ...uebernommen].flatMap((row) => (row.id ? [row.id] : [])));
}

/**
 * Alle offenen Eingänge dieser Konten aus der Umsatzliste, die je Abfrage höchstens eine Seite liefert: die erste Seite,
 * und steht sie an der Grenze, die übrigen Seiten nach der Zahl der Treffer.
 */
async function alleOffenenEingaenge(kontoIds: readonly string[]) {
  const suche = { text: "", richtung: "zugang" } as const;
  const erste = await listTransactions(kontoIds, "offen", suche, undefined, 0);
  const treffer = (await listenGrenze(kontoIds, "offen", suche, erste.length))?.treffer ?? 0;
  const weitere = Array.from({ length: Math.max(0, Math.ceil(treffer / UMSATZ_LISTENLIMIT) - 1) }, (_, i) => (i + 1) * UMSATZ_LISTENLIMIT);
  const seiten = await Promise.all(weitere.map((offset) => listTransactions(kontoIds, "offen", suche, undefined, offset)));
  return [erste, ...seiten].flat();
}

/**
 * Offene Eingänge dieser Konten, die nie zugeordnet waren und nicht über die REST-API kamen. Wer eine Zuordnung aufhebt,
 * hat entschieden: Die Automatik bucht denselben Umsatz nicht wieder.
 */
async function offeneEingaenge(kontoIds: readonly string[]) {
  const umsaetze = await alleOffenenEingaenge(kontoIds);
  if (umsaetze.length === 0) return [];
  // Nur die Zuordnungen und Lieferungen dieser Umsätze, nicht aller je gebuchten der Konten
  const ids = umsaetze.map((umsatz) => umsatz.id);
  const [beruehrt, extern] = await Promise.all([
    db.selectDistinct({ id: schema.allocations.transactionId }).from(schema.allocations).where(unter(schema.allocations.transactionId, ids)),
    ausExternerQuelle(ids),
  ]);
  const schonZugeordnet = new Set(beruehrt.map((row) => row.id));
  return umsaetze.filter((umsatz) => !schonZugeordnet.has(umsatz.id) && !extern.has(umsatz.id));
}

/** Ob der Umsatz eine Zuordnung hat, etwa aus einem gleichzeitigen Lauf (Import und stündlicher Lauf) oder von Hand */
async function zugeordnet(transactionId: string): Promise<boolean> {
  const [zeile] = await db.select({ id: schema.allocations.id }).from(schema.allocations).where(eq(schema.allocations.transactionId, transactionId)).limit(1);
  return zeile !== undefined;
}

/**
 * Die zuletzt gemeldete Meldung je Umsatz im stündlichen Lauf. Ein Eingang, der sich nie buchen lässt, soll die
 * Überwachung nicht jede Stunde neu warnen lassen (docs/installation-ueberwachung.md: ein Fehler zählt einmal, dann
 * wartet der Job, wie der Kontoabruf). Neu gemeldet wird, wenn sich die Meldung ändert oder der Umsatz zwischendurch
 * ohne Meldung war; nach einem Neustart einmal. Versucht wird es trotzdem jede Stunde.
 */
const gemeldet = new Map<string, string>();

/**
 * Die Zahlungen zu den Rechnungen, die ein eindeutiger Eingang trifft, die älteste zuerst: Von zwei Zahlungen derselben
 * Rechnung ist die zweite die doppelte, und bei Ist-Versteuerung bestimmt die erste den Monat der Umsatzsteuer (§ 13
 * Abs. 1 Nr. 1 b UStG). Ohne die, die ihr Konto schon wieder zurückgebucht hat (auto-zuordnung-rueckbuchung.ts), aber
 * mit denen, die nur eine Person zuordnen darf: `eindeutig` nennt die übrigen.
 */
async function kandidatenVon(eingaenge: Awaited<ReturnType<typeof offeneEingaenge>>) {
  const [items, own] = await Promise.all([openItems(), ownAccounts()]);
  // Nur ein genau offener Betrag kommt in Frage; ein Shop hat sonst Tausende Eingänge ohne Rechnung in Haben, und jeder
  // liefe gegen alle offenen Posten
  const betraege = new Set(items.map((item) => item.open));
  const umsaetze = eingaenge.filter((umsatz) => betraege.has(umsatz.open));
  if (umsaetze.length === 0) return null;
  // Vorauswahl mit einem Stand für alle; gebucht wird je Umsatz am neu berechneten Vorschlag
  const rechnungZu = eindeutigeRechnung(await merkmaleVon(umsaetze.map((umsatz) => umsatz.id)));
  const paare = (await mitHinweisen(umsaetze, items, own, own)).flatMap((eingang) => {
    const item = rechnungZu(eingang, items);
    return item ? [{ eingang, item }] : [];
  });
  const eindeutig = new Set(paare.map(({ eingang }) => eingang.id));
  const rang = ({ eingang }: ZahlungZurRechnung) => `${eingang.bookingDate} ${eindeutig.has(eingang.id) ? 0 : 1}`;
  const zahlungen = (await ohneZurueckgeholte(await zahlungenZu(paare))).toSorted((a, b) => rang(a).localeCompare(rang(b)));
  const nur: NurWenn = (zeile, posten) => rechnungZu(zeile, posten) !== null;
  return { zahlungen, eindeutig, nur };
}

/**
 * Bucht auf den Konten mit eingeschalteter Automatik jeden eindeutigen Zahlungseingang auf seine Rechnung, über
 * `bestaetigeVorschlaege`, also mit denselben Prüfungen, Sperren und derselben Buchung wie „Bestätigen“ in der Liste;
 * beim Zahlungsdienstleister brutto, seine Gebühr bleibt ein eigener Umsatz (auto-gebuehren.ts bucht sie bei PayPal auf Wunsch).
 * Jeder Umsatz in seiner eigenen Transaktion: Scheitert einer, bleiben die anderen gebucht, und zwei Eingänge zur selben
 * Rechnung buchen nur den ersten, weil der zweite danach keinen Vorschlag mehr hat. Bleibt der erste liegen, auch
 * weil ihn nur eine Person zuordnen darf, bleibt es auch der zweite. Ohne eingeschaltetes Konto kostet der Lauf eine Abfrage.
 */
async function rechnungenZuordnen(): Promise<AutoLauf> {
  const kontoIds = await kontenMitAutomatik();
  const eingaenge = kontoIds.length > 0 ? await offeneEingaenge(kontoIds) : [];
  const auswahl = eingaenge.length > 0 ? await kandidatenVon(eingaenge) : null;
  if (!auswahl) return { gebucht: 0, meldungen: [] };
  const gebucht: number[] = [];
  const meldungen: Meldung[] = [];
  const liegengeblieben = new Set<string>();
  for (const { eingang, item } of auswahl.zahlungen) {
    const { id, bookingDate, counterpartyName } = eingang;
    if (liegengeblieben.has(item.id)) continue;
    if (!auswahl.eindeutig.has(id)) {
      liegengeblieben.add(item.id);
      continue;
    }
    // Von Hand bucht Haben auch in einen gemeldeten Monat, und der Abgleich im Journal verlangt danach eine berichtigte
    // Meldung; ohne Klick sähe das niemand. Ein abgeschlossenes Jahr ließe die Buchung ohnehin scheitern
    if (await periodReported(db, bookingDate)) {
      const umsatz = `${counterpartyName || "ohne Gegenpartei"} vom ${formatDate(bookingDate)}`;
      liegengeblieben.add(item.id);
      meldungen.push({
        umsatzId: id,
        text: `Automatische Zuordnung: Der Umsatz ${umsatz} bleibt ein Vorschlag, sein Zeitraum ist schon gemeldet (Voranmeldung, Jahreserklärung oder abgeschlossenes Jahr). Ordne ihn von Hand zu, wenn er dorthin gehört.`,
      });
      continue;
    }
    try {
      gebucht.push(await bestaetigeVorschlaege(AUTO_ZUORDNUNG_ACTOR, [id], { nur: auswahl.nur, buchung: { ibanAmKontakt: false } }));
    } catch (error) {
      // Hat ein anderer Lauf oder eine Person den Umsatz inzwischen zugeordnet, ist nichts schiefgegangen
      if (await zugeordnet(id)) continue;
      liegengeblieben.add(item.id);
      meldungen.push({ umsatzId: id, text: `Automatische Zuordnung: ${error instanceof Error ? error.message : "Unbekannter Fehler"}` });
    }
  }
  return { gebucht: gebucht.reduce((summe, anzahl) => summe + anzahl, 0), meldungen };
}

/**
 * Ein Lauf der Automatik mit seinen Meldungen. `einmalMelden` (stündlicher Lauf, scheduler.ts) lässt Meldungen weg, die
 * schon im vorigen Lauf zum selben Umsatz kamen; nach einem Import stehen alle im Log.
 */
export async function automatischZuordnen({ einmalMelden = false }: { einmalMelden?: boolean } = {}): Promise<{
  gebucht: number;
  fehler: string[];
}> {
  const rechnungen = await rechnungenZuordnen();
  const gebuehren = await gebuehrenBuchen();
  const gebucht = rechnungen.gebucht + gebuehren.gebucht;
  const meldungen = [...rechnungen.meldungen, ...gebuehren.meldungen];
  if (!einmalMelden) return { gebucht, fehler: meldungen.map((m) => m.text) };
  const neu = meldungen.filter((m) => gemeldet.get(m.umsatzId) !== m.text);
  gemeldet.clear();
  for (const m of meldungen) gemeldet.set(m.umsatzId, m.text);
  return { gebucht, fehler: neu.map((m) => m.text) };
}

/**
 * Nach einem Import oder Abruf: Der Import ist dann schon gespeichert, ein Fehler der Automatik darf ihn nicht scheitern
 * lassen. Er steht im Log, und der stündliche Lauf (scheduler.ts) versucht es erneut.
 */
export async function zuordnenNachImport(lauf: typeof automatischZuordnen = automatischZuordnen): Promise<void> {
  try {
    const { gebucht, fehler } = await lauf();
    if (gebucht > 0) console.log(`Automatische Zuordnung: ${gebucht} Umsätze zugeordnet`);
    for (const meldung of fehler) console.warn(meldung);
  } catch (error) {
    console.error("Automatische Zuordnung", error);
  }
}
