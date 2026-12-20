import {
  ACCOUNTS,
  EXPENSE_CATEGORIES,
  arbeitszimmerAufstellung,
  belegReferenz,
  formatEuro,
  isLegacyLineOnNewInputTaxAccount,
  istOffenerPostenKonto,
  kalenderjahrZeitraum,
  pauschaleMonateAusDetails,
  roundHalfAwayFromZero,
  zahlungsAnteil,
  type ArbeitszimmerAufstellung,
  type AufstellungBelegQuelle,
  type AufstellungKostenzeile,
  type AufstellungPauschale,
  type AufstellungZeile,
  type Kontenrahmen,
  type EuerJournalZeile,
} from "@haben/core";
import { buildArbeitszimmerAufstellungPdf } from "@haben/dokumente";
import { and, eq, gte, inArray, lt, lte } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { euerAusJournal } from "../auswertungen/euer-journal.ts";
import { offenerPosten, zwischenkontoAlsVorsteuer } from "../auswertungen/euer-journal-buchungen.ts";
import { euerYear } from "./annual.ts";
import { type Beleg, type Betraege, belege } from "./arbeitszimmer-belege.ts";

/*
 * Jahresaufstellung des häuslichen Arbeitszimmers (#2934, #3538): der Abruf an der Anlage EÜR.
 *
 * Bezugsbasis der Zeilen ist das wirksame Zahlungsdatum nach § 11 Abs. 2 EStG (#3525): Die Ereignisse kommen aus demselben
 * EÜR-Lauf (`euerAusJournal` mit dem Callback `beitraege`), der auch die Anlage EÜR rechnet. Ein Beleg auf Ziel erzeugt je
 * Zahlung, Bareinnahme oder Verrechnung eine Zeile am Tag des Ereignisses; ein Beleg ohne Zahlung steht ohne Datum im Block
 * „Ohne Zahlung“. Direkt gebuchte Zeilen (privat bezahlt, Kasse, manuell, Import) stehen an ihrem Buchungstag. Die Beträge
 * der Anzeige teilen sich bei Teilzahlungen kumulativ im Verhältnis der gebuchten Anteile (Blocker 2.3), die Vorsteuer kommt
 * aus den gebuchten Vorsteuerzeilen derselben Buchungen (Blocker 3). Die Fläche steht an der Entnahme (`allocation`), je Beleg
 * eine; die Bezeichnung je Zeile kommt aus der Positionsbeschreibung der Gruppe, sonst Dauerbeleg, sonst Lieferant, sonst
 * fester Ersatztext (#3519). Nachgerechnet wird nichts: Die Zeilen sind die gebuchten Beträge, die Pauschale ist die
 * gebuchte, und der Abgleich gegen `figures.arbeitszimmer` steht als Hinweis auf dem Blatt, wenn er nicht aufgeht.
 */

/**
 * Die Konten des häuslichen Arbeitszimmers, SKR03 und SKR04 (kontenplan.ts). Ein eigenes Sachkonto (#270) kann es hier
 * nicht geben: `EXPENSE_CATEGORIES.arbeitszimmer.nicht` führt „eigenesKonto“, `ownAccountProblem` lehnt die
 * Elternkategorie ab und `ownAccountParents` führt sie nicht (ADR arbeitszimmer-eine-kategorie: 4288 und 6348 sind die
 * einzigen Konten). Deshalb genügt der Vergleich der rohen Journalzeile gegen diese zwei Nummern; eine Auflösung wie im
 * EÜR-Lauf (`resolveOwnAccount`) hätte hier nichts zu tun.
 */
const KONTEN: string[] = [EXPENSE_CATEGORIES.arbeitszimmer.SKR03, EXPENSE_CATEGORIES.arbeitszimmer.SKR04];

/** Das Konto, auf dem die Aufwendungen des Arbeitszimmers stehen, in der Anlage EÜR (euer-felder.ts) */
const KENNZAHL = "E6003101";

/** Eine Journalzeile, wie die Aufstellung sie braucht: Konto, Betrag, Steuerschlüssel, Kostenstelle und Buchung */
interface Journalzeile {
  entryId: string;
  account: string;
  debit: number;
  credit: number;
  taxCode: string | null;
  kost1: string | null;
  kost2: string | null;
}

/** Eine Dokumentbuchung (`sourceType` document) eines Belegs, mit ihren Zeilen in Journalreihenfolge */
interface Dokumentbuchung {
  entryId: string;
  date: string;
  kontenrahmen: Kontenrahmen;
  zeilen: Journalzeile[];
}

/** Ein Ereignis aus dem EÜR-Lauf: eine Zahlung, ein Zahlungsstorno, eine Verrechnung oder eine direkt gebuchte Zeile */
interface Ereignis {
  /** Buchungs-ID oder bei einer Verrechnung die ID der Verrechnungszeile (`document_settlements.id`) */
  id: string;
  date: string;
  sourceType: string;
  sourceId: string;
  kontenrahmen: Kontenrahmen;
  documentId: string | null;
  /** Ankunftsreihenfolge im EÜR-Lauf, bricht Gleichstand am selben Tag */
  reihenfolge: number;
}

/**
 * Der Steuersatz einer Aufwandszeile, wie er in ihrem Steuerschlüssel steht (`inputTaxCode`, posting.ts). Ohne Eintrag
 * bleibt der Satz offen: `keineVSt` trägt den Aufwand ohne Vorsteuerabzug, `VStAndere` einen eigenen Satz.
 */
const STEUERSCHLUESSEL: Readonly<Record<string, number>> = { VSt19: 1900, VSt7: 700, VSt16: 1600, VSt5: 500 };
const satzAusSchluessel = (schluessel: string | null): number | null => (schluessel === null ? null : (STEUERSCHLUESSEL[schluessel] ?? null));

/** Die Konten der abziehbaren Vorsteuer im Rahmen der Buchung (Blocker 3, Tabelle 3.1; kontenplan.ts) */
function vorsteuerKonten(kontenrahmen: Kontenrahmen): Set<string> {
  const a = ACCOUNTS[kontenrahmen];
  return new Set<string>([...Object.values(a.vorsteuer), a.vorsteuerNochNichtAbziehbar, a.vorsteuerRc, ...Object.values(a.vorsteuerIge)]);
}

/**
 * Eine Vorsteuerzeile derselben Buchung: Konto der abziehbaren Vorsteuer, aber nicht die Bestandsregel der EÜR
 * (`isLegacyLineOnNewInputTaxAccount` aus @haben/core: die 2020-Konten 16 %, 5 % und der eigene Satz zählen nur mit
 * passendem Schlüssel). Dieselbe Regel wie die EÜR, nicht eine zweite Fassung daneben.
 */
function istVorsteuerzeile(kontenrahmen: Kontenrahmen, zeile: { account: string; taxCode: string | null }): boolean {
  return vorsteuerKonten(kontenrahmen).has(zeile.account) && !isLegacyLineOnNewInputTaxAccount(kontenrahmen, zeile);
}

/** Die gebuchte Jahrespauschale des Jahres nach Storno: Betrag und Monate, oder null ohne Buchung */
async function pauschaleImJahr(year: number, q: Db | Tx): Promise<AufstellungPauschale | null> {
  const p = schema.pauschalen;
  const zeitraum = kalenderjahrZeitraum(year); // Kalenderjahr: Arbeitszimmer nur mit EÜR (Einzelunternehmen, GbR)
  const rows = await q
    .select({ id: p.id, amount: p.amount, details: p.details, reversesId: p.reversesId })
    .from(p)
    .where(and(eq(p.art, "arbeitszimmer"), gte(p.date, zeitraum.von), lte(p.date, zeitraum.bis)));
  const aufgehoben = new Set(rows.flatMap((r) => (r.reversesId ? [r.reversesId] : [])));
  const aktiv = rows.filter((r) => !r.reversesId && !aufgehoben.has(r.id));
  if (aktiv.length === 0) return null;
  const monate = [...new Set(aktiv.flatMap((r) => pauschaleMonateAusDetails(r.details)))].sort((a, b) => a - b);
  return { betrag: aktiv.reduce((summe, r) => summe + r.amount, 0), monate };
}

/** Kein Betrag aus einer Position: die nicht abziehbare Vorsteuer neben dem Netto (§ 15 Abs. 4 UStG) */
const OHNE: Betraege = { netto: 0, steuer: 0, privat: 0 };

/** Der Betrag einer Zeile: `offen` heißt, zwei Gruppen tragen denselben Betrag (#3000); `ohnePosition`, keine Gruppe bildet ihn mit Netto und Steuer */
interface Zuordnung {
  betraege: Betraege;
  beschreibung: string;
  offen: boolean;
  ohnePosition: boolean;
}

/**
 * Die Beträge einer Buchungszeile. Das Journal bildet je Konto, Steuerschlüssel und Kostenstelle eine Aufwandszeile
 * (`sammleAufwandszeilen`, document-split.ts), der Beleg hält dieselben Gruppen aus seinen Positionen (bei einer
 * Abrechnung aus ihrem Saldo, arbeitszimmer-belege.ts): Netto, Steuer und die Entnahme dieser Gruppe gehören zu dieser
 * Zeile, nicht die Summe des Steuersatzes — sonst trüge jede Zeile zweier Kostenstellen den ganzen Privatanteil. Den Satz
 * nennt der Steuerschlüssel (VSt19, VSt7 …); ohne ihn bucht das Journal je Satz `Netto + Steuer` (`keineVSt`, etwa ohne
 * Vorsteuerabzug), und die Zeile gehört zu der Gruppe mit ihrem Betrag. Hat eine Buchung nur eine Zeile auf dem Konto,
 * trägt diese den ganzen Beleg — aber nur, wenn ihr Betrag zu ihm passt: mit Satz im Schlüssel sein Netto, unter
 * `keineVSt` Netto und Steuer zusammen. Sonst trägt sie keinen Betrag aus dem Beleg.
 *
 * Ohne Satz im Schlüssel entscheidet der Betrag, und er entscheidet nur, wenn er es belegt: genau eine Gruppe trifft ihn
 * genau, oder genau eine liegt im Cent-Spielraum. Zwei Gruppen mit demselben Betrag (etwa 19 % und 0 % nebeneinander unter
 * `keineVSt`) lassen sich aus dem Journal nicht auseinanderhalten; dann trägt die Zeile keinen dieser Beträge und das Blatt
 * sagt es, statt dass sie still die erste Gruppe übernimmt (#3000).
 */
function betraegeDerZeile(
  beleg: Beleg,
  zeile: { taxCode: string | null; kost1: string | null; kost2: string | null; betrieblich: number },
  allein: boolean,
): Zuordnung {
  const satz = satzAusSchluessel(zeile.taxCode);
  const betrag = Math.abs(zeile.betrieblich);
  if (allein) {
    // Ein Cent Spiel wie unten, weil die Steuer je Satz gerundet wird
    const erwartet = zeile.taxCode === "keineVSt" ? beleg.ganz.netto + beleg.ganz.steuer : beleg.ganz.netto;
    const satzPasst = satz === null || beleg.gruppen.some((g) => g.satz === satz);
    if (satzPasst && Math.abs(Math.abs(erwartet) - betrag) <= 1)
      return { betraege: beleg.ganz, beschreibung: beleg.ganz.beschreibung, offen: false, ohnePosition: false };
    return { betraege: OHNE, beschreibung: "", offen: false, ohnePosition: true };
  }
  const eigene = beleg.gruppen.filter((g) => g.kost1 === zeile.kost1 && g.kost2 === zeile.kost2);
  if (satz !== null) {
    // Der Satz im Schlüssel benennt die Gruppe; nennt er zwei, ist auch das kein Beleg für eine davon
    const treffer = eigene.filter((g) => g.satz === satz);
    if (treffer.length === 1) return { betraege: treffer[0]!, beschreibung: treffer[0]!.beschreibung, offen: false, ohnePosition: false };
    return { betraege: OHNE, beschreibung: "", offen: treffer.length > 1, ohnePosition: treffer.length === 0 };
  }
  // Ein Cent Spiel, weil die Steuer je Satz gerundet wird
  const kandidaten = eigene.filter((g) => Math.abs(Math.abs(g.netto + g.steuer) - betrag) <= 1);
  // Gibt es einen genauen Treffer, entscheidet er: Die Zeile trägt den Betrag dieser Gruppe centgenau, eine zweite liegt
  // nur im Spielraum daneben. Bleiben zwei genaue oder zwei ungenaue Treffer, entscheidet nichts mehr.
  const genau = kandidaten.filter((g) => Math.abs(g.netto + g.steuer) === betrag);
  const eindeutig = genau.length === 1 ? genau[0] : kandidaten.length === 1 ? kandidaten[0] : undefined;
  if (eindeutig) return { betraege: eindeutig, beschreibung: eindeutig.beschreibung, offen: false, ohnePosition: false };
  const beschreibung = kandidaten.length > 1 ? kandidaten[0]!.beschreibung : "";
  return { betraege: OHNE, beschreibung, offen: kandidaten.length > 1, ohnePosition: kandidaten.length === 0 };
}

/** Die Anzeigespalten Betr. netto, USt betr., Betr. brutto und Privat brutto einer Zeile */
interface Anzeige {
  netto: number;
  steuer: number;
  brutto: number;
  privat: number;
}

/** Kumulativer Anteil eines Ereignisses an einem vollen Betrag einer Belegzeile (Blocker 2.3) */
function anteilig(feld: number, linie: number, bisher: number, danach: number): number {
  if (linie === 0) return 0;
  return roundHalfAwayFromZero((feld * danach) / linie) - roundHalfAwayFromZero((feld * bisher) / linie);
}

/**
 * Die Spalten einer Teilzahlungszeile aus dem vollen Betrag der Belegzeile und dem kumulierten Anteil (Blocker 2.3).
 * `ohnePosition` steht in den Spalten mit 0,00 € — ihr Betrag ist kein Bruttobetrag einer Position, sondern die zusätzlich
 * gebuchte nicht abziehbare Vorsteuer (§ 15 Abs. 4 UStG), die sonst doppelt in Betr. brutto/Gesamt zählte; er steht in
 * E6003101 und wird im Hinweis genannt. `offen` trägt ihren gebuchten Anteil unter Betr. brutto, weil er ein Bruttobetrag
 * einer nicht zuordenbaren Position ist.
 */
function anzeigeFuerTeil(zuordnung: Zuordnung | null, linie: number, bisher: number, danach: number, anteilBetrieblich: number): Anzeige {
  if (!zuordnung) return { netto: anteilBetrieblich, steuer: 0, brutto: anteilBetrieblich, privat: 0 };
  if (zuordnung.ohnePosition) return { netto: 0, steuer: 0, brutto: 0, privat: 0 };
  if (zuordnung.offen) return { netto: 0, steuer: 0, brutto: anteilBetrieblich, privat: 0 };
  const vorzeichen = Math.sign(linie) || 1;
  const netto = anteilig(vorzeichen * Math.abs(zuordnung.betraege.netto), linie, bisher, danach);
  const steuer = anteilig(vorzeichen * Math.abs(zuordnung.betraege.steuer), linie, bisher, danach);
  const privat = anteilig(vorzeichen * Math.abs(zuordnung.betraege.privat), linie, bisher, danach);
  return { netto, steuer, brutto: netto + steuer, privat };
}

/** Die Spalten einer voll gebuchten Zeile: dieselben Regeln wie bei der Teilzahlung, ohne Aufteilung */
function anzeigeVoll(zuordnung: Zuordnung | null, betrieblich: number): Anzeige {
  if (!zuordnung) return { netto: betrieblich, steuer: 0, brutto: betrieblich, privat: 0 };
  if (zuordnung.ohnePosition) return { netto: 0, steuer: 0, brutto: 0, privat: 0 };
  if (zuordnung.offen) return { netto: 0, steuer: 0, brutto: betrieblich, privat: 0 };
  const vorzeichen = Math.sign(betrieblich) || 1;
  const netto = vorzeichen * Math.abs(zuordnung.betraege.netto);
  const steuer = vorzeichen * Math.abs(zuordnung.betraege.steuer);
  const privat = vorzeichen * Math.abs(zuordnung.betraege.privat);
  return { netto, steuer, brutto: netto + steuer, privat };
}

/** Bezeichnung einer Zeile: Gruppenbeschreibung → Dauerbeleg-Name → Lieferant → fester Ersatztext (#3519) */
function bezeichnungAus(zuordnung: Zuordnung | null, beleg: Beleg | undefined): string {
  const text = zuordnung?.beschreibung ?? "";
  if (text.trim() !== "") return text;
  if ((beleg?.dauerbelegName ?? "").trim() !== "") return beleg!.dauerbelegName!;
  if ((beleg?.supplierName ?? "").trim() !== "") return beleg!.supplierName;
  return "Aufwendungen für das häusliche Arbeitszimmer";
}

/** Die Belegquelle eines Dokuments aus den geladenen Metadaten; ohne Beleg bleiben die Angaben leer */
function quelleFuerDokument(dokumentId: string, beleg: Beleg | undefined): AufstellungBelegQuelle {
  return {
    id: dokumentId,
    rechnungsnummer: beleg?.invoiceNumber ?? null,
    dateiname: beleg?.dateiname ?? null,
    belegdatum: beleg?.documentDate ?? null,
    lieferant: beleg?.supplierName ?? null,
    vorlagenname: beleg?.dauerbelegName ?? null,
    beschreibung: beleg?.beschreibung ?? null,
    dokumentId,
  };
}

/** Die Belegquelle einer Buchung ohne Dokument (manuell, Import, Konto ohne Beleg) */
function quelleOhneDokument(schluessel: string): AufstellungBelegQuelle {
  return {
    id: schluessel,
    rechnungsnummer: null,
    dateiname: null,
    belegdatum: null,
    lieferant: null,
    vorlagenname: null,
    beschreibung: null,
    dokumentId: null,
  };
}

/** Alle Dokumentbuchungen (`sourceType` document) der Belege, ohne Jahresfilter, nach Datum, Anlage und ID */
async function dokumentBuchungen(ids: readonly string[], q: Db | Tx): Promise<Map<string, Dokumentbuchung[]>> {
  const result = new Map<string, Dokumentbuchung[]>();
  if (ids.length === 0) return result;
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const rows = await q
    .select({
      sourceId: e.sourceId,
      entryId: e.id,
      date: e.date,
      kontenrahmen: e.kontenrahmen,
      account: l.account,
      debit: l.debit,
      credit: l.credit,
      taxCode: l.taxCode,
      kost1: l.kost1,
      kost2: l.kost2,
    })
    .from(l)
    .innerJoin(e, eq(e.id, l.entryId))
    .where(and(eq(e.sourceType, "document"), inArray(e.sourceId, [...ids])))
    .orderBy(e.date, e.createdAt, e.id);
  const jeBuchung = new Map<string, Dokumentbuchung & { sourceId: string }>();
  for (const r of rows) {
    const key = `${r.sourceId}|${r.entryId}`;
    let b = jeBuchung.get(key);
    if (!b) {
      b = { sourceId: r.sourceId, entryId: r.entryId, date: r.date, kontenrahmen: r.kontenrahmen as Kontenrahmen, zeilen: [] };
      jeBuchung.set(key, b);
    }
    b.zeilen.push({
      entryId: r.entryId,
      account: r.account,
      debit: r.debit,
      credit: r.credit,
      taxCode: r.taxCode,
      kost1: r.kost1,
      kost2: r.kost2,
    });
  }
  for (const b of jeBuchung.values()) {
    const liste = result.get(b.sourceId) ?? [];
    liste.push({ entryId: b.entryId, date: b.date, kontenrahmen: b.kontenrahmen, zeilen: b.zeilen });
    result.set(b.sourceId, liste);
  }
  return result;
}

/** Die Zeilen der Ereignisbuchungen, je Buchungs-ID */
async function ereignisZeilen(ids: readonly string[], q: Db | Tx): Promise<Map<string, Journalzeile[]>> {
  const result = new Map<string, Journalzeile[]>();
  if (ids.length === 0) return result;
  const l = schema.journalLines;
  const rows = await q
    .select({
      entryId: l.entryId,
      account: l.account,
      debit: l.debit,
      credit: l.credit,
      taxCode: l.taxCode,
      kost1: l.kost1,
      kost2: l.kost2,
    })
    .from(l)
    .where(inArray(l.entryId, [...ids]));
  for (const r of rows) {
    const liste = result.get(r.entryId) ?? [];
    liste.push({
      entryId: r.entryId,
      account: r.account,
      debit: r.debit,
      credit: r.credit,
      taxCode: r.taxCode,
      kost1: r.kost1,
      kost2: r.kost2,
    });
    result.set(r.entryId, liste);
  }
  return result;
}

interface KostenzeilenErgebnis {
  kosten: AufstellungZeile[];
  ohneZahlung: AufstellungZeile[];
  quellen: AufstellungBelegQuelle[];
  offen: AufstellungZeile[];
  ohnePosition: AufstellungZeile[];
  vorsteuerAbziehbar: number;
}

/**
 * Die Zeilen der Aufstellung aus dem Journal (#3538): Ereignisse aus dem EÜR-Lauf, je Beleg die Anteile der Zahlungen nach
 * `zahlungsAnteil` mit `bisher`, die Vorsteuer aus den gebuchten Vorsteuerzeilen der Buchungen und die Belege ohne Zahlung.
 * Pauschalenbuchungen zählen nicht als Aufwand.
 */
async function kostenzeilen(year: number, q: Db | Tx): Promise<KostenzeilenErgebnis> {
  const e = schema.journalEntries;
  const l = schema.journalLines;
  const s = schema.documentSettlements;
  const zeitraum = kalenderjahrZeitraum(year);
  const naechstesJahr = kalenderjahrZeitraum(year + 1);

  // Verrechnungen des Jahres: ihr Betrag ersetzt die ausgeglichene Buchung (wirkungVerrechnung, euer-journal-wirkung.ts:190)
  const verrechnungen = await q
    .select({ id: s.id, betrag: s.amount })
    .from(s)
    .where(and(gte(s.date, zeitraum.von), lt(s.date, naechstesJahr.von)));
  const verrechnungBetrag = new Map(verrechnungen.map((v) => [v.id, v.betrag]));

  // Ereignisse aus dem EÜR-Lauf: Zahlungen, Verrechnungen und direkt gebuchte Zeilen mit Wirkung auf das Arbeitszimmer
  const ereignisse: Ereignis[] = [];
  await euerAusJournal(year, q, false, (b, wirkung) => {
    const az = wirkung.zeilen["ausgabe:arbeitszimmer"] ?? 0;
    if (b.documentId === null) {
      // Direkt gebuchte Zeile: sourceType document (privat bezahlt, Kasse) oder eine Buchung ohne Beleg (manuell, Import).
      // Die Pauschale steht auf demselben Konto, ist aber kein Aufwand; Ziel-Belege (~Belegbuchung auf Ziel) liefern eine
      // leere Wirkung und fallen hier ebenfalls weg (euer-journal-wirkung.ts:277–281).
      if (b.invoiceId !== null || b.sourceType === "verrechnung" || az === 0) return;
      if (b.sourceType !== "document" && b.sourceType !== "manuell" && b.sourceType !== "import" && b.sourceType !== "kasse") return;
    }
    ereignisse.push({
      id: b.id,
      date: b.date,
      sourceType: b.sourceType,
      sourceId: b.sourceId,
      kontenrahmen: b.kontenrahmen,
      documentId: b.documentId,
      reihenfolge: ereignisse.length,
    });
  });

  // Zeilen aller Ereignisbuchungen und aller Ziel-Belege
  const ereignisIds = [...new Set(ereignisse.filter((ev) => ev.sourceType !== "verrechnung").map((ev) => ev.id))];
  const zeilenVonEreignis = await ereignisZeilen(ereignisIds, q);

  // Kandidaten für Belege: Ziele der Ereignisse, direkt gebuchte Dokumente und Belegbuchungen des Jahres (für „ohne Zahlung“)
  const zielIds = new Set(ereignisse.flatMap((ev) => (ev.documentId === null ? [] : [ev.documentId])));
  const direktDokumentIds = new Set(ereignisse.filter((ev) => ev.documentId === null && ev.sourceType === "document").map((ev) => ev.sourceId));
  const jahresBelegIds = new Set(
    (
      await q
        .select({ sourceId: e.sourceId })
        .from(e)
        .innerJoin(l, eq(l.entryId, e.id))
        .where(and(eq(e.sourceType, "document"), gte(e.date, zeitraum.von), lt(e.date, naechstesJahr.von), inArray(l.account, KONTEN)))
    ).map((r) => r.sourceId),
  );
  const kandidaten = [...new Set([...zielIds, ...direktDokumentIds, ...jahresBelegIds])];
  const buchungenVonDoc = await dokumentBuchungen(kandidaten, q);
  const belegMetadaten = await belege(kandidaten, q);

  const kostenInJahr: AufstellungZeile[] = [];
  const ohneZahlungListe: AufstellungZeile[] = [];
  const offen: AufstellungZeile[] = [];
  const ohnePosition: AufstellungZeile[] = [];
  const quellen = new Map<string, AufstellungBelegQuelle>();
  let vorsteuerAbziehbar = 0;

  const quelleSetzen = (quelle: AufstellungBelegQuelle) => {
    if (!quellen.has(quelle.id)) quellen.set(quelle.id, quelle);
  };
  const zeileBauen = (args: {
    beleg: string;
    bezeichnung: string;
    datum: string | null;
    anzeige: Anzeige;
    betrieblich: number;
    konto: string;
    flaeche: AufstellungKostenzeile["flaeche"];
    zuordnung: Zuordnung | null;
  }): AufstellungZeile => {
    const zeile: AufstellungZeile = {
      beleg: args.beleg,
      bezeichnung: args.bezeichnung,
      datum: args.datum,
      netto: args.anzeige.netto,
      steuer: args.anzeige.steuer,
      brutto: args.anzeige.brutto,
      betrieblich: args.betrieblich,
      privat: args.anzeige.privat,
      konto: args.konto,
      zeile: KENNZAHL,
      flaeche: args.flaeche,
    };
    if (args.zuordnung?.offen) offen.push(zeile);
    if (args.zuordnung?.ohnePosition) ohnePosition.push(zeile);
    return zeile;
  };

  // 1. Ziel-Belege (offener Posten): je Zahlungsereignis und Arbeitszimmer-Journalzeile eine Zeile am Ereignistag
  const hatEreignis = new Set<string>();
  for (const docId of zielIds) {
    const docEreignisse = ereignisse.filter((ev) => ev.documentId === docId).sort((a, b) => a.date.localeCompare(b.date) || a.reihenfolge - b.reihenfolge);
    const buchungen = buchungenVonDoc.get(docId) ?? [];
    if (buchungen.length === 0) continue;
    const alleZeilen = buchungen.flatMap((b) => b.zeilen);
    if (!alleZeilen.some((z) => KONTEN.includes(z.account))) continue;
    const kr = buchungen[0]!.kontenrahmen;
    const gesamt = alleZeilen.filter((z) => offenerPosten(kr, z)).reduce((summe, z) => summe + z.debit - z.credit, 0);
    // Storniert: Der Beleg zählt nicht (weder Zeilen noch „Ohne Zahlung“; euer-journal-wirkung.ts:324)
    if (gesamt === 0) continue;
    const beleg = belegMetadaten.get(docId);
    const quelle = quelleFuerDokument(docId, beleg);
    // Verteilzeilen ohne offene Posten, Zwischenkonto 1548→Vorsteuer; die Zeilen tragen ihre Buchungs-ID weiter (Spread)
    const verteilzeilen = zwischenkontoAlsVorsteuer(kr, alleZeilen) as unknown as Journalzeile[];
    const azJeBuchung = new Map<string, number>();
    for (const z of alleZeilen) if (KONTEN.includes(z.account)) azJeBuchung.set(z.entryId, (azJeBuchung.get(z.entryId) ?? 0) + 1);
    // Kumulierter Anteil je AZ-Journalzeile (Index in `verteilzeilen`). Jedes Jahresblatt beginnt bei 0 und rundet je Jahr
    // für sich; die Blätter zusammen können darum um einen Cent vom Beleg abweichen (zahlung.test.ts Fall 9).
    const kumuliert = new Map<number, number>();
    let bisher = 0;

    for (const ev of docEreignisse) {
      let ausgeglichen: number;
      if (ev.sourceType === "verrechnung") {
        // Verrechnung (euer-journal-wirkung.ts:190, 63–75): gespeichert beim Beleg negativ, ausgeglichen ist -betrag
        ausgeglichen = -(verrechnungBetrag.get(ev.id) ?? 0);
      } else {
        const lines = zeilenVonEreignis.get(ev.id) ?? [];
        ausgeglichen = lines.filter((z) => istOffenerPostenKonto(ev.kontenrahmen, z.account)).reduce((summe, z) => summe + z.debit - z.credit, 0);
      }
      const betrag = -ausgeglichen;
      if (betrag === 0) continue;
      const anteilZeilen = zahlungsAnteil(kr, verteilzeilen as EuerJournalZeile[], gesamt, betrag, bisher);
      // Vorsteuer aus den gebuchten Vorsteuerzeilen der Belegbuchung, anteilig zum Ereignis (Blocker 3.2)
      for (let i = 0; i < verteilzeilen.length; i++) {
        const vz = verteilzeilen[i]!;
        if (!istVorsteuerzeile(kr, vz)) continue;
        const anteil = anteilZeilen[i]!;
        vorsteuerAbziehbar += anteil.debit - anteil.credit;
      }
      for (let i = 0; i < verteilzeilen.length; i++) {
        const line = verteilzeilen[i]!;
        if (!KONTEN.includes(line.account)) continue;
        const anteil = anteilZeilen[i]!;
        const share = anteil.debit - anteil.credit;
        const bisherZeile = kumuliert.get(i) ?? 0;
        const danachZeile = bisherZeile + share;
        kumuliert.set(i, danachZeile);
        if (share === 0) continue;
        const linie = line.debit - line.credit;
        const allein = (azJeBuchung.get(line.entryId) ?? 0) === 1;
        const zuordnung = beleg ? betraegeDerZeile(beleg, { taxCode: line.taxCode, kost1: line.kost1, kost2: line.kost2, betrieblich: linie }, allein) : null;
        const anzeige = anzeigeFuerTeil(zuordnung, linie, bisherZeile, danachZeile, share);
        quelleSetzen(quelle);
        kostenInJahr.push(
          zeileBauen({
            beleg: docId,
            bezeichnung: bezeichnungAus(zuordnung, beleg),
            datum: ev.date,
            anzeige,
            betrieblich: share,
            konto: line.account,
            flaeche: beleg?.flaeche ?? null,
            zuordnung,
          }),
        );
      }
      hatEreignis.add(docId);
      bisher += betrag;
    }
  }

  // 2. Direkt gebuchte Zeilen (kein offener Posten): eine Zeile je Arbeitszimmer-Journalzeile am Buchungstag, volle Beträge
  const direktAlsDokument = new Set<string>();
  for (const ev of ereignisse) {
    if (ev.documentId !== null) continue;
    const lines = zeilenVonEreignis.get(ev.id) ?? [];
    const azLines = lines.filter((z) => KONTEN.includes(z.account));
    if (azLines.length === 0) continue;
    const belegKey = ev.sourceType === "document" ? ev.sourceId : `journal:${ev.id}`;
    const beleg = ev.sourceType === "document" ? belegMetadaten.get(ev.sourceId) : undefined;
    if (ev.sourceType === "document") {
      quelleSetzen(quelleFuerDokument(ev.sourceId, beleg));
      direktAlsDokument.add(ev.sourceId);
    } else {
      quelleSetzen(quelleOhneDokument(belegKey));
    }
    const kr = ev.kontenrahmen;
    // Vorsteuerzeilen derselben Buchung (Datum der Buchung)
    for (const z of lines) if (istVorsteuerzeile(kr, z)) vorsteuerAbziehbar += z.debit - z.credit;
    const allein = azLines.length === 1;
    for (const line of azLines) {
      const betrieblich = line.debit - line.credit;
      const zuordnung = beleg ? betraegeDerZeile(beleg, { taxCode: line.taxCode, kost1: line.kost1, kost2: line.kost2, betrieblich }, allein) : null;
      const anzeige = anzeigeVoll(zuordnung, betrieblich);
      kostenInJahr.push(
        zeileBauen({
          beleg: belegKey,
          bezeichnung: bezeichnungAus(zuordnung, beleg),
          datum: ev.date,
          anzeige,
          betrieblich,
          konto: line.account,
          flaeche: beleg?.flaeche ?? null,
          zuordnung,
        }),
      );
    }
  }

  // 3. Belege ohne Zahlung: Belegbuchung im Jahr, offener Posten, kein Ereignis im Jahr
  for (const docId of jahresBelegIds) {
    if (hatEreignis.has(docId) || direktAlsDokument.has(docId)) continue;
    const buchungen = buchungenVonDoc.get(docId) ?? [];
    if (buchungen.length === 0) continue;
    const alleZeilen = buchungen.flatMap((b) => b.zeilen);
    if (!alleZeilen.some((z) => KONTEN.includes(z.account))) continue;
    const kr = buchungen[0]!.kontenrahmen;
    const gesamt = alleZeilen.filter((z) => offenerPosten(kr, z)).reduce((summe, z) => summe + z.debit - z.credit, 0);
    if (gesamt === 0) continue;
    const beleg = belegMetadaten.get(docId);
    quelleSetzen(quelleFuerDokument(docId, beleg));
    const azJeBuchung = new Map<string, number>();
    for (const z of alleZeilen) if (KONTEN.includes(z.account)) azJeBuchung.set(z.entryId, (azJeBuchung.get(z.entryId) ?? 0) + 1);
    for (const line of alleZeilen.filter((z) => KONTEN.includes(z.account))) {
      const betrieblich = line.debit - line.credit;
      const allein = (azJeBuchung.get(line.entryId) ?? 0) === 1;
      const zuordnung = beleg ? betraegeDerZeile(beleg, { taxCode: line.taxCode, kost1: line.kost1, kost2: line.kost2, betrieblich }, allein) : null;
      const anzeige = anzeigeVoll(zuordnung, betrieblich);
      ohneZahlungListe.push(
        zeileBauen({
          beleg: docId,
          bezeichnung: bezeichnungAus(zuordnung, beleg),
          datum: null,
          anzeige,
          betrieblich,
          konto: line.account,
          flaeche: beleg?.flaeche ?? null,
          zuordnung,
        }),
      );
    }
  }

  return {
    kosten: kostenInJahr,
    ohneZahlung: ohneZahlungListe,
    quellen: [...quellen.values()],
    offen,
    ohnePosition,
    vorsteuerAbziehbar,
  };
}

/** Eine Zeile als „Referenz vom Datum über Betrag“, wie die Hinweise sie nennen; ohne Datum steht es dabei */
function zeilenStellen(
  zeilen: readonly AufstellungZeile[],
  quellen: ReadonlyMap<string, AufstellungBelegQuelle>,
  ersteDaten: ReadonlyMap<string, string | null>,
): string[] {
  const betrag = (cents: number) => formatEuro(Math.abs(cents));
  const datum = (tag: string) => tag.split("-").reverse().join(".");
  const stelle = (z: AufstellungZeile) => {
    const quelle = quellen.get(z.beleg) ?? quelleOhneDokument(z.beleg);
    const referenz = belegReferenz(quelle, ersteDaten.get(z.beleg) ?? null);
    const tag = z.datum ? `vom ${datum(z.datum)}` : "ohne Datum";
    return `${referenz} ${tag} über ${betrag(z.betrieblich)}`;
  };
  // Ein Beleg kann mehrere solcher Zeilen haben; genannt wird er einmal
  return [...new Set(zeilen.map(stelle))];
}

/**
 * Hinweis auf dem Blatt, wenn der Betrag einer Zeile zu keiner Position eindeutig gehört (#3000): Ohne Satz im Schlüssel
 * tragen dort zwei Positionen denselben Betrag. Betr. netto und USt betr. stehen dann mit 0,00 € in der Zeile; Betr. brutto
 * trägt den gebuchten Betrag, der betriebliche Anteil steht unverändert in der Zeile E6003101.
 */
function offeneZeilenHinweis(
  zeilen: readonly AufstellungZeile[],
  quellen: ReadonlyMap<string, AufstellungBelegQuelle>,
  ersteDaten: ReadonlyMap<string, string | null>,
): string | null {
  if (zeilen.length === 0) return null;
  const stellen = zeilenStellen(zeilen, quellen, ersteDaten);
  return (
    `Bei ${zeilen.length === 1 ? "einer Zeile" : `${zeilen.length} Zeilen`} dieses Blattes steht nicht fest, welche Position des Belegs den Betrag trägt (${stellen.join(", ")}): ` +
    "Ohne Steuersatz im Schlüssel (keineVSt) ergeben dort mehrere Positionen denselben Betrag, und die Buchungszeile allein belegt keine davon. " +
    "Betr. netto und USt betr. stehen in diesen Zeilen mit 0,00 €, der Betrag unter Betr. brutto; der betriebliche Anteil steht unverändert in der Zeile E6003101. " +
    "Die Summe privat auf diesem Blatt kann deshalb zu niedrig sein, denn diese Zeilen tragen keinen Privatanteil."
  );
}

/**
 * Hinweis, wenn eine Buchungszeile gar keinen Betrag einer Position trägt (#3000, #3538): Unter keineVSt bucht das Journal
 * Beträge, die kein Netto einer Position sind — bei teilweisem Vorsteuerabzug die nicht abziehbare Vorsteuer (§ 15 Abs. 4
 * UStG). Betr. netto, USt betr. und Betr. brutto stehen mit 0,00 €, der gebuchte Betrag nur in der Zeile E6003101; so bleibt
 * er aus den Positionen heraus und zählt nicht doppelt in Betr. brutto/Gesamt.
 */
function ohnePositionHinweis(
  zeilen: readonly AufstellungZeile[],
  quellen: ReadonlyMap<string, AufstellungBelegQuelle>,
  ersteDaten: ReadonlyMap<string, string | null>,
): string | null {
  if (zeilen.length === 0) return null;
  return (
    `Bei ${zeilen.length === 1 ? "einer Zeile" : `${zeilen.length} Zeilen`} dieses Blattes stammt der Betrag aus keiner Position des Belegs (${zeilenStellen(zeilen, quellen, ersteDaten).join(", ")}): ` +
    "Ohne Steuersatz im Schlüssel (keineVSt) bucht das Journal Beträge, die kein Netto einer Position sind — bei teilweisem " +
    "Vorsteuerabzug die nicht abziehbare Vorsteuer (§ 15 Abs. 4 UStG). " +
    "Betr. netto, USt betr. und Betr. brutto stehen in diesen Zeilen mit 0,00 €; der gebuchte Betrag steht nur in der Zeile E6003101. " +
    "Die Summe privat auf diesem Blatt kann deshalb zu niedrig sein, denn diese Zeilen tragen keinen Privatanteil."
  );
}

/**
 * Hinweis, wenn die Zeilen des Blattes und die Anlage EÜR auseinanderliegen. Beide kommen aus demselben EÜR-Lauf; eine
 * Differenz ist ein Rundungsbetrag aus einer Ratenzahlung über die Jahresgrenze: Das Blatt teilt die Raten dieses Jahres
 * kumulativ (`bisher`), die EÜR rechnet über alle Raten des Belegs fort.
 */
async function abgleichHinweis(year: number, kosten: readonly AufstellungZeile[], pauschale: AufstellungPauschale | null): Promise<string | null> {
  const euer = await euerYear(year);
  const kostenSumme = kosten.reduce((summe, z) => summe + z.betrieblich, 0);
  // figures.arbeitszimmer trägt die Belege UND die Jahrespauschale (annual.ts); erst ohne die Pauschale ist es der Vergleich
  const erwartet = (euer.figures.arbeitszimmer ?? 0) - euer.jahrespauschale;
  if (kostenSumme === erwartet && (pauschale?.betrag ?? 0) === euer.jahrespauschale) return null;
  const text = (cents: number) => formatEuro(cents);
  return (
    `Abgleich mit der Anlage EÜR: Die Zeilen dieses Blattes ergeben ${text(kostenSumme)}, die Zeile E6003101 ohne Jahrespauschale ${text(erwartet)}. ` +
    "Die Differenz ist ein Rundungsbetrag: Bei einem Beleg, der in Raten über die Jahresgrenze bezahlt wird, teilt dieses Blatt die Raten des Jahres, die Anlage EÜR rechnet über alle Raten des Belegs fort. " +
    "Beide Werte stammen aus demselben EÜR-Lauf."
  );
}

/** Das Tor beider Funktionen: Aufwendungen auf dem Konto (bezahlt oder ohne Zahlung) oder eine gebuchte Jahrespauschale */
const aufwendungenVorhanden = (
  kosten: readonly AufstellungZeile[],
  ohneZahlung: readonly AufstellungZeile[],
  pauschale: AufstellungPauschale | null,
): boolean => kosten.length + ohneZahlung.length > 0 || pauschale !== null;

/** Die erste Datenangabe je Beleg für den Referenz-Fallback „Beleg vom …“ der Hinweise */
function ersteDatenJeBeleg(kosten: readonly AufstellungZeile[], ohneZahlung: readonly AufstellungZeile[]): Map<string, string | null> {
  const result = new Map<string, string | null>();
  for (const z of [...kosten, ...ohneZahlung]) {
    if (z.datum === null) {
      if (!result.has(z.beleg)) result.set(z.beleg, null);
      continue;
    }
    const bisher = result.get(z.beleg);
    if (bisher == null || z.datum.localeCompare(bisher) < 0) result.set(z.beleg, z.datum);
  }
  return result;
}

/**
 * Die Aufstellung eines Jahres, oder null, wenn das Jahr weder Aufwendungen noch eine Jahrespauschale auf dem Arbeitszimmer
 * hat. Das Tor ist die Datenlage, nicht die Rechtsform: Belege mit Fläche gibt es auch in der GbR.
 */
export async function arbeitszimmerAufstellungJahr(year: number, q: Db | Tx = db): Promise<ArbeitszimmerAufstellung | null> {
  const [{ kosten, ohneZahlung, quellen, offen, ohnePosition, vorsteuerAbziehbar }, pauschale] = await Promise.all([
    kostenzeilen(year, q),
    pauschaleImJahr(year, q),
  ]);
  if (!aufwendungenVorhanden(kosten, ohneZahlung, pauschale)) return null;
  const aufstellung = arbeitszimmerAufstellung({
    jahr: year,
    kosten,
    ohneZahlung,
    belege: quellen,
    pauschale,
    vorsteuerAbziehbar,
  });
  const quellenVon = new Map(quellen.map((quelle) => [quelle.id, quelle]));
  const ersteDaten = ersteDatenJeBeleg(kosten, ohneZahlung);
  const offenHinweis = offeneZeilenHinweis(offen, quellenVon, ersteDaten);
  if (offenHinweis) aufstellung.hinweise.push(offenHinweis);
  const ohneHinweis = ohnePositionHinweis(ohnePosition, quellenVon, ersteDaten);
  if (ohneHinweis) aufstellung.hinweise.push(ohneHinweis);
  const hinweis = await abgleichHinweis(year, kosten, pauschale);
  if (hinweis) aufstellung.hinweise.push(hinweis);
  return aufstellung;
}

/**
 * Ob das Jahr ein Blatt hat, ohne es zu bauen: dieselbe Entscheidung wie `arbeitszimmerAufstellungJahr`. Das Tor ist die
 * Datenlage und nicht die Zahl der Anlage EÜR: Ein Beleg auf Ziel zählt hier mit, in `figures.arbeitszimmer` erst mit der
 * Zahlung (§ 11 EStG). Ohne diese Abfrage bliebe der Abruf an der Anlage EÜR aus.
 */
export async function arbeitszimmerAufstellungVorhanden(year: number, q: Db | Tx = db): Promise<boolean> {
  const [{ kosten, ohneZahlung }, pauschale] = await Promise.all([kostenzeilen(year, q), pauschaleImJahr(year, q)]);
  return aufwendungenVorhanden(kosten, ohneZahlung, pauschale);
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
  const ansprechpartner = {
    name: firma.name,
    strasse: firma.strasse ?? "",
    plz: firma.plz ?? "",
    ort: firma.ort ?? "",
  };
  return {
    pdf: buildArbeitszimmerAufstellungPdf(aufstellung, ansprechpartner, stand),
    filename: `Jahresaufstellung-Arbeitszimmer-${year}.pdf`,
  };
}
