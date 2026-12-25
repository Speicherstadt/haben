import {
  abziehbarerAnteil,
  abziehbareSteuer,
  addDays,
  aehnlicherBetrag,
  computeInvoiceTotals,
  darlehensZinsen,
  dauerbelegFaellig,
  dauerbelegPositionen,
  dauerbelegSummen,
  EXPENSE_CATEGORIES,
  imZeitraum,
  invoicePosting,
  invoiceRecurrenceDueDate,
  invoiceRecurrenceSchedule,
  kostenartOf,
  leistungsdatum,
  lieferantGruppen,
  recurrenceParts,
  vorlagenTermine,
  type Cents,
  type ExpenseCategory,
  type Kontenrahmen,
  type PlanIst,
  type PlanKostenart,
  type PlanQuelle,
  type PlanQuellePosten,
  type Zeitraum,
} from "@haben/core";
import { and, asc, between, eq, isNotNull, isNull, notInArray, or } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { darlehenZahlungen } from "../bank/index.ts";
import { kleinunternehmerHistory, type Company } from "../stammdaten/index.ts";
import type { QuellenAngabe } from "./bwa-angaben.ts";

/*
 * Was Haben für das Planjahr schon kennt (#1611): Dauerbelege, wiederkehrende Rechnungen, AfA und Darlehenszinsen, in den
 * Kostenarten und Monaten der BWA. In EÜR-Jahren zählt der Tag der Fälligkeit, in Bilanzjahren der Tag des Belegs bzw. der
 * Leistung. Was davon schon im Ist der Basis steckt, erkennt planVorbelegung über `quelleVon`.
 */

/** Woher ein Istbetrag stammt; die Zuordnung führt zum Darlehen */
export interface IstQuelle {
  rechnungId: string | null;
  belegId: string | null;
  zuordnungId: string | null;
  anlageId: string | null;
}

type IstMitQuelle = Omit<PlanIst, "partner" | "quelle"> & { quelle: IstQuelle };

export interface QuellenVorgaben {
  /** Das Wirtschaftsjahr, das geplant wird, und wie sein Gewinn ermittelt wird */
  jahr: Zeitraum;
  art: "euer" | "bilanz";
  heute: string;
  company: Company;
  /** Istbeträge des Planjahres; für die AfA, die auch ohne Buchung schon in der BWA steht */
  imPlanjahr: readonly IstMitQuelle[];
}

/** Eine Quelle, bevor ihr Geschäftspartner feststeht; `kontakt` nur bei Vorlagen */
type Quelle = Omit<PlanQuelle, "partner"> & { kontakt?: QuellenAngabe["kontakt"] };

export async function bekannteQuellen(v: QuellenVorgaben, q: Db | Tx) {
  const [dauerbelege, wiederkehrende, anlagen, darlehen] = [
    await ausDauerbelegen(v, q),
    await ausVorlagen(v, q),
    await ausAnlagen(v, q),
    await ausDarlehen(v, q),
  ];
  return {
    /** Rechnung oder Beleg hinter einem Istbetrag; Storno und Korrektur gehören zu ihrer Rechnung */
    vorgangVon: ({ rechnungId, belegId }: IstQuelle): string | null => (rechnungId ? wiederkehrende.ersteRechnung(rechnungId) : belegId),
    quellen: [...dauerbelege.quellen, ...wiederkehrende.quellen, ...anlagen, ...darlehen.quellen],
    /** Dauerbeleg, Vorlage, Anlage oder Darlehen hinter einem Istbetrag */
    quelleVon: ({ kostenart, quelle }: Pick<IstMitQuelle, "kostenart" | "quelle">): string | null =>
      dauerbelege.vorlageVon.get(quelle.belegId ?? "") ??
      wiederkehrende.vorlageVon(quelle.rechnungId ?? "") ??
      darlehen.darlehenVon.get(quelle.zuordnungId ?? "") ??
      (kostenart === "abschreibungen" && anlagen.some((a) => a.id === quelle.anlageId) ? quelle.anlageId : null),
  };
}

/** Kostenart eines Erfolgskontos, wie die BWA sie zeigt; null für Bilanzkonten und die Bestandsveränderungen, die niemand plant */
function planKostenart(kontenrahmen: Kontenrahmen, konto: string): PlanKostenart | null {
  const kostenart = kostenartOf(kontenrahmen, konto);
  return kostenart === "bestandsveraenderungen" ? null : kostenart;
}

/** Ein Zeitraum, der alle Termine umfasst, deren Tag noch ins Jahr fallen kann: Zahlungsziel und Leistungszeitraum verschieben ihn */
function weit({ von, bis }: Zeitraum, recurrence: string): Zeitraum {
  const { weeks, months } = recurrenceParts(recurrence);
  const tage = 500 + (weeks ?? 0) * 7 + (months ?? 0) * 31;
  return { von: addDays(von, -tage), bis: addDays(bis, tage) };
}

interface Termin {
  termin: string;
  datum: string;
}

interface Vorlage {
  nextDate: string;
  recurrence: string;
  anchorDay: number;
  endDate: string | null;
  /** Legt weiter Belege bzw. Rechnungen an; sonst zählen nur die Termine vor dem nächsten */
  aktiv: boolean;
  /** Termine, zu denen es einen Beleg bzw. eine Rechnung gibt, und deren Datum */
  angelegt: readonly Termin[];
  /** Ähnliche Belege desselben Partners von Hand: Sie treten an die Stelle eines gelöschten */
  vonHand?: readonly string[];
}

/**
 * Tage im Planjahr je Termin; `tag` macht aus dem Termin Fälligkeit oder Leistung. `termine` rechnet über das Ende hinaus. Was
 * angelegt ist, gilt mit seinem Datum, auch wenn Rhythmus oder nächster Termin seitdem geändert sind. Dazu kommen die Termine
 * vor dem ersten angelegten und ab dem nächsten. Aus der Lücke dazwischen, etwa einer Pause, zählt nur ein Monat mit einem
 * Beleg von Hand.
 */
function tageImJahr(vorlage: Vorlage, ab: string, jahr: Zeitraum, tag: (termin: string) => string | null) {
  const { endDate, aktiv, nextDate, recurrence, angelegt } = vorlage;
  // Bei Monaten zählt der Monat, wie in dauerbelegPeriode
  const periode = (termin: string) => (recurrenceParts(recurrence).weeks === null ? termin.slice(0, 7) : termin);
  const perioden = new Set(angelegt.map((t) => periode(t.termin)));
  const erste = [...perioden].sort()[0];
  const monateVonHand = new Set(vorlage.vonHand?.map((datum) => datum.slice(0, 7)));
  const imJahr = (termine: readonly string[]): Termin[] =>
    termine.flatMap((termin) => {
      const datum = tag(termin);
      return datum && imZeitraum(jahr, datum) ? [{ termin, datum }] : [];
    });
  const kommt = (termin: string) => {
    if (perioden.has(periode(termin)) || (endDate !== null && termin > endDate)) return false;
    if (termin >= nextDate) return aktiv;
    return erste === undefined || periode(termin) < erste || monateVonHand.has(termin.slice(0, 7));
  };
  const alle = imJahr(vorlagenTermine(vorlage, ab, weit(jahr, recurrence)));
  return { termine: alle.map((t) => t.datum), geltende: [...imJahr(angelegt.map((t) => t.datum)), ...alle.filter((t) => kommt(t.termin))] };
}

/** Warum im Planjahr nichts kommt: beendet, oder aktiv und ohne Termin darin, etwa alle zwei Jahre */
const warumNichts = (beendet: string | null, geltende: readonly unknown[]) => beendet ?? (geltende.length === 0 ? "Kein Termin im Planjahr" : null);

/** Der früheste bekannte Termin einer Vorlage */
const frueheste = (tage: readonly (string | null | undefined)[], nextDate: string) => tage.reduce<string>((min, t) => (t && t < min ? t : min), nextDate);

const jeKostenart = (betraege: readonly { kostenart: PlanKostenart | null; betrag: Cents }[], datum: string): PlanQuellePosten[] =>
  betraege.flatMap(({ kostenart, betrag }) => (kostenart && betrag !== 0 ? [{ kostenart, datum, betrag }] : []));

/**
 * Aufwand eines Dauerbelegs je Termin nach Kostenart: Netto und die nicht abziehbare Steuer jeder Position, wie der Beleg bucht.
 * Entnahme und Einfuhrumsatzsteuer haben keine Kostenart; ein eigenes Konto zählt bei seiner Kategorie, die an der Position steht.
 */
async function ausDauerbelegen({ jahr, art, company }: QuellenVorgaben, q: Db | Tx) {
  const { recurringDocuments: r, documents: d } = schema;
  const vorlagen = await q.select().from(r).orderBy(asc(r.name), asc(r.id));
  const belege = await q
    .select({ id: d.id, vorlage: d.recurringDocumentId, termin: d.recurringPeriod, datum: d.documentDate })
    .from(d)
    .where(isNotNull(d.recurringDocumentId));
  const vonHand = await q
    .select({ kontakt: d.supplierContactId, name: d.supplierName, ustId: d.supplierUstId, datum: d.documentDate, brutto: d.gross })
    .from(d)
    .where(and(isNull(d.recurringDocumentId), between(d.documentDate, jahr.von, jahr.bis)));
  // Erst die Vorlagen, dann die Belege von Hand
  const lieferanten = lieferantGruppen([
    ...vorlagen.map((v) => ({ kontaktId: v.supplierContactId, ustIds: [v.supplierUstId], namen: [v.supplierName] })),
    ...vonHand.map((b) => ({ kontaktId: b.kontakt, ustIds: [b.ustId], namen: [b.name] })),
  ]);
  const kleinunternehmer = await kleinunternehmerHistory(q);
  const kostenart = (kategorie: ExpenseCategory) =>
    // Sofort abgeschriebene Hardware steht in der BWA der EÜR bei den Abschreibungen (form43Zeile)
    art === "euer" && kategorie === "hardware"
      ? ("abschreibungen" as const)
      : planKostenart(company.kontenrahmen, EXPENSE_CATEGORIES[kategorie][company.kontenrahmen]);

  const quellen = vorlagen.map((v, nr): Quelle => {
    const eigene = belege.filter((b) => b.vorlage === v.id);
    const ab = frueheste([v.startDate, ...eigene.map((b) => b.datum)], v.nextDate);
    const faellig = (termin: string) => (art === "euer" && v.payment === "bank" ? dauerbelegFaellig(termin, v.dueDays) : termin);
    const vorlage: Vorlage = {
      ...v,
      aktiv: v.status === "aktiv",
      angelegt: eigene.map((b) => ({ termin: b.termin!, datum: b.datum ?? b.termin! })),
      vonHand: vonHand.flatMap((b, i) =>
        lieferanten[vorlagen.length + i] === lieferanten[nr] && aehnlicherBetrag(b.brutto, dauerbelegSummen(v.amounts).gross) ? [b.datum!] : [],
      ),
    };
    const { termine, geltende } = tageImJahr(vorlage, ab, jahr, faellig);
    const aufwand = (termin: string) => {
      const mitVorsteuer = v.taxShown || v.kleinbetrag;
      const anteil = mitVorsteuer ? abziehbarerAnteil({ kleinunternehmer: kleinunternehmer(termin), ohneVorsteuerabzug: company.ohneVorsteuerabzug }, null) : 0;
      return dauerbelegPositionen(v).map((p) => ({ kostenart: kostenart(p.category), betrag: p.net + p.tax - abziehbareSteuer(p.tax, anteil) }));
    };
    const beendet = v.status !== "aktiv" || (v.endDate !== null && v.endDate < jahr.von);
    return {
      ...{ herkunft: "dauerbeleg", id: v.id, bezeichnung: v.name, termine },
      posten: geltende.flatMap(({ termin, datum }) => jeKostenart(aufwand(termin), datum)),
      ende: warumNichts(beendet ? `Dauerbeleg ${v.status === "pausiert" ? "pausiert" : "beendet"}` : null, geltende),
      kontakt: { id: v.supplierContactId, name: v.supplierName, ustIds: [v.supplierUstId] },
    };
  });
  return { quellen, vorlageVon: new Map(belege.map((b) => [b.id, b.vorlage!])) };
}

/** Erlöse der wiederkehrenden Rechnungen je Termin, auf den Konten, auf die ihre Rechnung bucht */
async function ausVorlagen({ jahr, art, company }: QuellenVorgaben, q: Db | Tx) {
  const { recurringInvoices: r, invoices: i, contacts: c } = schema;
  const vorlagen = await q.select({ v: r, kunde: c.name }).from(r).innerJoin(c, eq(c.id, r.contactId)).orderBy(asc(r.name), asc(r.id));
  const rechnungen = await q
    .select({ id: i.id, vorlage: i.recurringId, termin: i.recurringDate, korrigiert: i.correctsId })
    .from(i)
    .where(or(isNotNull(i.recurringId), isNotNull(i.correctsId)));
  const jeId = new Map(rechnungen.map((x) => [x.id, x]));
  // Storno und Korrektur gehören zu ihrer Rechnung, auch das Storno einer Korrektur
  const ersteRechnung = (id: string): string => {
    const korrigiert = jeId.get(id)?.korrigiert;
    return korrigiert ? ersteRechnung(korrigiert) : id;
  };

  const quellen = vorlagen.map(({ v, kunde }): Quelle => {
    // Ein Storno hat keinen eigenen Termin
    const angelegt = rechnungen.flatMap((x) => (x.vorlage === v.id && x.termin ? [{ termin: x.termin, datum: x.termin }] : []));
    const ab = frueheste(
      angelegt.map((t) => t.termin),
      v.nextDate,
    );
    const tag = (termin: string) => {
      if (art === "euer") return invoiceRecurrenceDueDate(termin, v.paymentTermDays, company.bundesland);
      const leistung = invoiceRecurrenceSchedule(termin, v.recurrence, v.servicePeriod, v.anchorDay)?.period;
      return leistungsdatum({ belegdatum: termin, leistungVon: leistung?.from, leistungBis: leistung?.to });
    };
    const { termine, geltende } = tageImJahr({ ...v, aktiv: v.active, angelegt }, ab, jahr, tag);
    // Nur die Erfolgskonten zählen, deshalb ist die Versteuerung gleich
    const erloese = invoicePosting(computeInvoiceTotals(v.lines, v.priceMode), company.kontenrahmen, "soll", v.taxTreatment).map((zeile) => ({
      kostenart: planKostenart(company.kontenrahmen, zeile.account),
      betrag: zeile.credit - zeile.debit,
    }));
    return {
      ...{ herkunft: "wiederkehrend", id: v.id, bezeichnung: v.name, termine },
      posten: geltende.flatMap(({ datum }) => jeKostenart(erloese, datum)),
      ende: warumNichts(!v.active || (v.endDate !== null && v.endDate < jahr.von) ? "Wiederkehrende Rechnung beendet oder pausiert" : null, geltende),
      kontakt: { id: v.contactId, name: kunde },
    };
  });
  return { quellen, ersteRechnung, vorlageVon: (id: string) => jeId.get(ersteRechnung(id))?.vorlage };
}

/**
 * AfA je Anlage, wie die BWA sie im Planjahr zeigt. Was im Jahr der Anschaffung ganz abgeschrieben wird (GWG, Computer und
 * Software), kommt jedes Jahr neu und bleibt deshalb beim Vorjahr.
 */
async function ausAnlagen({ jahr, imPlanjahr }: QuellenVorgaben, q: Db | Tx): Promise<Quelle[]> {
  const a = schema.assets;
  const anlagen = await q
    .select({ id: a.id, name: a.name })
    .from(a)
    .where(notInArray(a.method, ["gwg", "digital"]))
    .orderBy(asc(a.acquisitionDate), asc(a.name), asc(a.id));
  return anlagen.map(({ id, name }) => ({
    ...{ herkunft: "afa", id, bezeichnung: name, termine: [], ende: "Anlage abgeschrieben oder ausgeschieden" },
    posten: imPlanjahr
      .filter((i) => i.kostenart === "abschreibungen" && i.quelle.anlageId === id && imZeitraum(jahr, i.datum))
      .map(({ kostenart, datum, betrag }) => ({ kostenart, datum, betrag })),
  }));
}

/** Zinsen je Darlehen, fortgeschrieben wie in der Liquiditätsvorschau; Gebühren bleiben beim Vorjahr */
async function ausDarlehen({ jahr, heute, company }: QuellenVorgaben, q: Db | Tx) {
  const z = schema.allocations;
  const zuordnungen = await q
    .select({ id: z.id, darlehen: z.loanId })
    .from(z)
    .where(and(isNotNull(z.loanId), eq(z.loanPart, "zins")));
  const quellen = (await darlehenZahlungen(q)).map((darlehen): Quelle => {
    const { posten, getilgt } = darlehensZinsen({ darlehen, heute, jahr, bundesland: company.bundesland });
    return {
      ...{ herkunft: "darlehen", id: darlehen.id, bezeichnung: darlehen.name, termine: [], ende: getilgt ? "Darlehen getilgt" : null },
      posten: posten.map((p) => ({ kostenart: "zinsaufwand", ...p })),
    };
  });
  return { quellen, darlehenVon: new Map(zuordnungen.map((x) => [x.id, x.darlehen!])) };
}
