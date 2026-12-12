import {
  arbeitszimmerAufstellung,
  EXPENSE_CATEGORIES,
  flaechenSatz,
  type ArbeitszimmerAufstellung,
  type AufstellungKostenzeile,
  type AufstellungPauschale,
  type AufstellungZeitraum,
  pauschaleMonateAusDetails,
  zeitraeumeAusMonaten,
} from "@haben/core";
import { buildArbeitszimmerAufstellungPdf } from "@haben/dokumente";
import { and, eq, gte, inArray, lt, ne } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { euerYear } from "./annual.ts";

/*
 * Jahresaufstellung des häuslichen Arbeitszimmers (#2934, Plan Fassung 2): der Abruf an der Anlage EÜR.
 *
 * Die Beträge kommen je Buchungszeile aus dem Journal (`journal_lines`), dort stimmt das Vorzeichen auch bei einem Storno;
 * das Journal führt je Steuersatz eine eigene Aufwandszeile (document-posting.ts), deshalb hängen Netto, Steuer und der
 * private Anteil am Satz der Zeile und nicht am ganzen Beleg. Eine Pauschalenbuchung auf demselben Konto (4288/6348) zählt
 * nicht als Aufwand, sondern ist der andere Weg. Fläche und
 * Bezeichnung stehen in `document_splits`: Die Entnahme einer Position trägt `allocation` und verweist über `parent_id`
 * auf ihre Ausgangsposition (docs/adr/positionen-allocation.md). Zeiträume kommen aus `details.monate` der gebuchten
 * Pauschale, ohne Buchung gilt „Jahr“ (#2934, Empfehlung 2). Nachgerechnet wird nichts: Die Zeilen sind die gebuchten
 * Beträge, die Pauschale ist die gebuchte, und der Abgleich gegen `figures.arbeitszimmer` steht als Hinweis auf dem Blatt,
 * wenn er nicht aufgeht.
 */

/** Die Konten des häuslichen Arbeitszimmers, SKR03 und SKR04 (kontenplan.ts); ein Jahr ist in einem Kontenrahmen gebucht */
const KONTEN = [EXPENSE_CATEGORIES.arbeitszimmer.SKR03, EXPENSE_CATEGORIES.arbeitszimmer.SKR04];

/** Das Konto, auf dem die Aufwendungen des Arbeitszimmers stehen, in der Anlage EÜR (euer-felder.ts) */
const KENNZAHL = "E6003101";

/** Netto, Steuer und privater Anteil eines Belegs, getrennt nach Steuersatz */
interface Betraege {
  netto: number;
  steuer: number;
  privat: number;
}

interface Beleg {
  supplierName: string;
  invoiceNumber: string;
  /** Bezeichnung aus der ersten Position mit Text */
  beschreibung: string;
  flaeche: AufstellungKostenzeile["flaeche"];
  /** Je Steuersatz (Basispunkte) Netto, Steuer und Entnahme seiner Positionen */
  jeSatz: Map<number, Betraege>;
  /** Alle Sätze zusammen: Die Beträge eines Belegs, der in einer einzigen Buchungszeile steht */
  ganz: Betraege;
}

/**
 * Der Steuersatz einer Aufwandszeile, wie er in ihrem Steuerschlüssel steht (`inputTaxCode`, posting.ts). Ohne Eintrag
 * bleibt der Satz offen: `keineVSt` trägt den Aufwand ohne Vorsteuerabzug, `VStAndere` einen eigenen Satz.
 */
const STEUERSCHLUESSEL: Readonly<Record<string, number>> = { VSt19: 1900, VSt7: 700, VSt16: 1600, VSt5: 500 };
const satzAusSchluessel = (schluessel: string | null): number | null => (schluessel === null ? null : (STEUERSCHLUESSEL[schluessel] ?? null));

/** Tausendstel (Fläche wie gespeichert) in Quadratmetern, zwei Nachkommastellen */
const quadratmeter = (milli: number) => Math.round(milli / 10) / 100;

/** Fläche einer Entnahme in Quadratmetern und Hundertsteln Prozent, wie sie am Beleg steht */
function flaecheAus(allocation: unknown): AufstellungKostenzeile["flaeche"] {
  if (!allocation || typeof allocation !== "object") return null;
  const a = allocation as { kind?: string; business?: number; total?: number };
  if (a.kind !== "area" || typeof a.business !== "number" || typeof a.total !== "number" || a.total <= 0) return null;
  return {
    arbeitszimmer: quadratmeter(a.business),
    wohnung: quadratmeter(a.total),
    prozent: flaechenSatz({ business: a.business, total: a.total }).betrieblich,
  };
}

/** Bezeichnung, Beträge und Fläche der Belege dieses Jahres; ein Eintrag je Beleg, die Beträge je Steuersatz */
async function belege(ids: readonly string[], q: Db | Tx): Promise<Map<string, Beleg>> {
  const result = new Map<string, Beleg>();
  if (ids.length === 0) return result;
  const d = schema.documents;
  const s = schema.documentSplits;
  const docs = await q
    .select({ id: d.id, supplierName: d.supplierName, invoiceNumber: d.invoiceNumber })
    .from(d)
    .where(inArray(d.id, [...ids]));
  const zeilen = await q
    .select({
      id: s.id,
      documentId: s.documentId,
      category: s.category,
      description: s.description,
      taxRate: s.taxRate,
      net: s.net,
      tax: s.tax,
      parentId: s.parentId,
      allocation: s.allocation,
    })
    .from(s)
    .where(inArray(s.documentId, [...ids]));
  for (const doc of docs) {
    const positionen = zeilen.filter((z) => z.documentId === doc.id && z.category === "arbeitszimmer");
    if (positionen.length === 0) continue;
    const entnahmen = zeilen.filter((z) => z.parentId !== null && positionen.some((p) => p.id === z.parentId) && z.allocation !== null);
    // Eine Fläche je Beleg: Zwei Räume an einem Beleg lassen sich nicht auf eine Zeile zurückführen
    const flaechen = [...new Set(entnahmen.map((z) => JSON.stringify(z.allocation)))];
    const jeSatz = new Map<number, Betraege>();
    const betraege = (satz: number): Betraege => {
      const vorhanden = jeSatz.get(satz);
      if (vorhanden) return vorhanden;
      const neu = { netto: 0, steuer: 0, privat: 0 };
      jeSatz.set(satz, neu);
      return neu;
    };
    for (const p of positionen) {
      const b = betraege(p.taxRate);
      b.netto += p.net;
      b.steuer += p.tax;
    }
    // Die Entnahme gehört zu ihrer Ausgangsposition und trägt deren Satz (Trigger haben_check_split_parent_id)
    for (const e of entnahmen) betraege(e.taxRate).privat += e.net;
    const ganz = { netto: 0, steuer: 0, privat: 0 };
    for (const b of jeSatz.values()) {
      ganz.netto += b.netto;
      ganz.steuer += b.steuer;
      ganz.privat += b.privat;
    }
    result.set(doc.id, {
      supplierName: doc.supplierName,
      invoiceNumber: doc.invoiceNumber,
      beschreibung: positionen.map((z) => z.description).find((text) => text.trim() !== "") ?? "",
      flaeche: flaechen.length === 1 ? flaecheAus(entnahmen[0]!.allocation) : null,
      jeSatz,
      ganz,
    });
  }
  return result;
}

/** Die gebuchte Jahrespauschale des Jahres nach Storno: Betrag und Monate, oder null ohne Buchung */
async function pauschaleImJahr(year: number, q: Db | Tx): Promise<AufstellungPauschale | null> {
  const p = schema.pauschalen;
  const rows = await q
    .select({ id: p.id, amount: p.amount, details: p.details, reversesId: p.reversesId })
    .from(p)
    .where(and(eq(p.art, "arbeitszimmer"), gte(p.date, `${year}-01-01`), lt(p.date, `${year + 1}-01-01`)));
  const aufgehoben = new Set(rows.flatMap((r) => (r.reversesId ? [r.reversesId] : [])));
  const aktiv = rows.filter((r) => !r.reversesId && !aufgehoben.has(r.id));
  if (aktiv.length === 0) return null;
  const monate = [...new Set(aktiv.flatMap((r) => pauschaleMonateAusDetails(r.details)))].sort((a, b) => a - b);
  return { betrag: aktiv.reduce((summe, r) => summe + r.amount, 0), monate };
}

/**
 * Die Beträge einer Buchungszeile: Das Journal führt je Steuersatz eine eigene Aufwandszeile, der Satz steht als
 * Steuerschlüssel daran (VSt19, VSt7 …). Netto, Steuer und die Entnahme dieses Satzes gehören deshalb zu dieser Zeile und
 * nicht die Summe des ganzen Belegs — sonst trüge jede Zeile den ganzen Privatanteil. Hat eine Buchung nur eine Zeile auf
 * dem Konto, trägt diese alle Sätze: Das Journal fasst ohne Vorsteuerabzug je Satz zu einer Zeile zusammen (keineVSt), und
 * die Stornobuchung spiegelt den Beleg in einer Zeile.
 */
function betraegeDerZeile(beleg: Beleg, schluessel: string | null, allein: boolean): Betraege {
  if (allein) return beleg.ganz;
  const satz = satzAusSchluessel(schluessel);
  const eigene = satz === null ? undefined : beleg.jeSatz.get(satz);
  // Ohne eigenen Satz trägt die Zeile keinen Betrag aus einer Position: die nicht abziehbare Vorsteuer neben dem Netto
  return eigene ?? { netto: 0, steuer: 0, privat: 0 };
}

/** Eine Zeile je Buchungszeile des Arbeitszimmer-Kontos; Pauschalenbuchungen zählen nicht als Aufwand */
async function kostenzeilen(year: number, q: Db | Tx): Promise<AufstellungKostenzeile[]> {
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const rows = await q
    .select({
      entryId: e.id,
      date: e.date,
      sourceType: e.sourceType,
      sourceId: e.sourceId,
      account: l.account,
      debit: l.debit,
      credit: l.credit,
      taxCode: l.taxCode,
    })
    .from(l)
    .innerJoin(e, eq(l.entryId, e.id))
    .where(and(gte(e.date, `${year}-01-01`), lt(e.date, `${year + 1}-01-01`), inArray(l.account, KONTEN), ne(e.sourceType, "eroeffnung")))
    .orderBy(e.date);
  // Der Beleg und die Pauschale stehen auf demselben Konto; die Herkunft hält sie auseinander (#2391)
  const belegZeilen = rows.filter((r) => r.sourceType !== "pauschale" && r.sourceType !== "pauschaleArbeitszimmer");
  const belegVon = await belege(
    belegZeilen.filter((r) => r.sourceType === "document").map((r) => r.sourceId),
    q,
  );
  // Wie viele Zeilen eine Buchung auf dem Konto hat: Eine einzige trägt alle Sätze des Belegs, mehrere tragen je ihren Satz
  const zeilenJeBuchung = new Map<string, number>();
  for (const r of belegZeilen) zeilenJeBuchung.set(r.entryId, (zeilenJeBuchung.get(r.entryId) ?? 0) + 1);
  return belegZeilen.map((r) => {
    const betrieblich = r.debit - r.credit;
    const beleg = r.sourceType === "document" ? belegVon.get(r.sourceId) : undefined;
    const betraege = beleg ? betraegeDerZeile(beleg, r.taxCode, (zeilenJeBuchung.get(r.entryId) ?? 0) === 1) : null;
    // Ein Storno ist eine eigene Buchung mit getauschten Seiten; Netto, Steuer und die Entnahme dazu tragen dasselbe Vorzeichen
    const vorzeichen = Math.sign(betrieblich);
    return {
      bezeichnung: beleg?.beschreibung || beleg?.supplierName || "Aufwendungen für das häusliche Arbeitszimmer",
      beleg: beleg?.invoiceNumber || null,
      datum: r.date,
      netto: betraege ? vorzeichen * Math.abs(betraege.netto) : betrieblich,
      steuer: betraege ? vorzeichen * Math.abs(betraege.steuer) : 0,
      betrieblich,
      privat: betraege ? vorzeichen * Math.abs(betraege.privat) : 0,
      konto: r.account,
      zeile: KENNZAHL,
      flaeche: beleg?.flaeche ?? null,
    };
  });
}

/** Hinweis, wenn die gebuchten Zeilen und die Anlage EÜR auseinanderliegen (etwa ein Beleg auf Ziel, der noch offen ist) */
async function abgleichHinweis(year: number, kosten: readonly AufstellungKostenzeile[], pauschale: AufstellungPauschale | null): Promise<string | null> {
  const euer = await euerYear(year);
  const kostenSumme = kosten.reduce((summe, z) => summe + z.betrieblich, 0);
  // figures.arbeitszimmer trägt die Belege UND die Jahrespauschale (annual.ts); erst ohne die Pauschale ist es der Vergleich
  const erwartet = (euer.figures.arbeitszimmer ?? 0) - euer.jahrespauschale;
  if (kostenSumme === erwartet && (pauschale?.betrag ?? 0) === euer.jahrespauschale) return null;
  const text = (cents: number) => `${(cents / 100).toFixed(2).replace(".", ",")} €`;
  return `Abgleich mit der Anlage EÜR: Die Zeilen dieses Blattes ergeben ${text(kostenSumme)}, die Zeile E6003101 ohne Jahrespauschale ${text(erwartet)}. Eine Differenz entsteht durch Belege, die erst mit der Zahlung zählen (§ 11 EStG), oder durch Buchungen, die keinem Beleg zugeordnet sind.`;
}

/** Das Tor beider Funktionen: Aufwendungen auf dem Konto oder eine gebuchte Jahrespauschale */
const aufwendungenVorhanden = (kosten: readonly AufstellungKostenzeile[], pauschale: AufstellungPauschale | null): boolean =>
  kosten.length > 0 || pauschale !== null;

/**
 * Die Aufstellung eines Jahres, oder null, wenn das Jahr weder Aufwendungen noch eine Jahrespauschale auf dem Arbeitszimmer
 * hat. Das Tor ist die Datenlage, nicht die Rechtsform: Belege mit Fläche gibt es auch in der GbR.
 */
export async function arbeitszimmerAufstellungJahr(year: number, q: Db | Tx = db): Promise<ArbeitszimmerAufstellung | null> {
  const [kosten, pauschale] = await Promise.all([kostenzeilen(year, q), pauschaleImJahr(year, q)]);
  if (!aufwendungenVorhanden(kosten, pauschale)) return null;
  const zeitraeume: AufstellungZeitraum[] = zeitraeumeAusMonaten(pauschale?.monate ?? []);
  const aufstellung = arbeitszimmerAufstellung({ jahr: year, zeitraeume, kosten, pauschale });
  const hinweis = await abgleichHinweis(year, kosten, pauschale);
  if (hinweis) aufstellung.hinweise.push(hinweis);
  return aufstellung;
}

/**
 * Ob das Jahr ein Blatt hat, ohne es zu bauen: dieselbe Entscheidung wie `arbeitszimmerAufstellungJahr`. Das Tor ist die
 * Datenlage und nicht die Zahl der Anlage EÜR: Ein Beleg auf Ziel steht im Journal und zählt hier mit, in
 * `figures.arbeitszimmer` erst mit der Zahlung (§ 11 EStG). Ohne diese Abfrage bliebe der Abruf an der Anlage EÜR aus.
 */
export async function arbeitszimmerAufstellungVorhanden(year: number, q: Db | Tx = db): Promise<boolean> {
  const [kosten, pauschale] = await Promise.all([kostenzeilen(year, q), pauschaleImJahr(year, q)]);
  return aufwendungenVorhanden(kosten, pauschale);
}

export interface ArbeitszimmerAufstellungDatei {
  pdf: Uint8Array;
  filename: string;
}

/** Die Aufstellung als PDF/A-3b; `stand` ist das Datum der Fußzeile und des Zeitstempels */
export async function arbeitszimmerAufstellungDatei(year: number, stand: string, q: Db | Tx = db): Promise<ArbeitszimmerAufstellungDatei | null> {
  const aufstellung = await arbeitszimmerAufstellungJahr(year, q);
  if (!aufstellung) return null;
  const firma = await loadCompany(q);
  return { pdf: buildArbeitszimmerAufstellungPdf(aufstellung, firma.name, stand), filename: `Jahresaufstellung-Arbeitszimmer-${year}.pdf` };
}
