import {
  betriebeAktiv,
  filingPeriodsOfYear,
  GRUPPE_OHNE_BETRIEB,
  GRUPPE_OHNE_KOST1,
  periodLabel,
  ustZahlungAnteile,
  ustZeilenJeBetrieb,
  vorjahresAnteil,
  type Cents,
  type UstZahlungEreignis,
  type VatPeriod,
} from "@haben/core";
import { euerUstZeilen } from "@haben/elster";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { listBetriebe } from "../kostenstellen/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { loadFrequencies, returnsForPeriod, ustvaPosten } from "../umsatzsteuer/index.ts";
import { betriebeUmsatzsteuer } from "./betriebe-umsatzsteuer.ts";
import { euerVerschiebung } from "./euer-jahreswechsel.ts";
import { euerForYear } from "./reports.ts";

/*
 * Zahlungen ans Finanzamt je Betrieb (#484, Stufe 2b), für die Zeilen „gezahlt“ und „erstattet“ der Anlage EÜR je Betrieb. Haben bucht
 * keine KOST1 an diese Zahlungen und teilt sie beim Lesen: nach der Zahllast je Betrieb, wie sie heute im Journal steht
 * (betriebeUmsatzsteuer), mit der Formel aus @haben/core (ust-zahlung-betriebe.ts). Journal, Voranmeldung, gemeinsame EÜR und
 * DATEV-Export bleiben unverändert. Die Aufteilung ist eine Vorgabe von Haben, mit der Steuerberatung abzustimmen.
 *
 * Ein Konto ist der Zeitraum einer Voranmeldung (a), die Sondervorauszahlung eines Jahres (b) oder der Abschluss eines Jahres (c). Das
 * Jahr in der EÜR bestimmt der Buchungstag im Journal mit der Verschiebung der Vorauszahlungen im Januar (euerVerschiebung). Was die Konten
 * nicht erklären (Zinsen, übernommene Buchungen, Zahlungen ohne Bezug), trägt der Rückfall-Betrieb als Rest gegen die gemeinsame EÜR.
 * Stufe 3 liest die Zeilen 18 und 59 je Betrieb von hier, nicht aus den Kostenanteilen.
 */

export interface UstZahlungZeile {
  id: string;
  datum: string;
  /** „USt 03/2026“, „Sondervorauszahlung 2026“, „Abschluss 2025“; null ohne Konto (Zahlung ohne Bezug ohne Treffer) */
  konto: string | null;
  /** Die Zahlung ans Finanzamt (positiv) bzw. Erstattung (negativ), ganz */
  betrag: Cents;
  /** Der Anteil des Betriebs daran */
  anteil: Cents;
}

export interface BetriebeUstZahlungenBetrieb {
  gruppe: string;
  name: string;
  isFallback: boolean;
  /** Zahllast des Jahres wie gebucht (Summe der Voranmeldungszeiträume), ohne Abzug einer Sondervorauszahlung */
  zahllast: Cents;
  gezahlt: Cents;
  erstattet: Cents;
  zahlungen: UstZahlungZeile[];
}

export interface BetriebeUstZahlungen {
  year: number;
  /** Zeilen der Anlage EÜR im Vordruck des Jahres */
  zeilen: { erstattet: number; gezahlt: number };
  betriebe: BetriebeUstZahlungenBetrieb[];
  /** Gezahlte minus erstattete Umsatzsteuer der gemeinsamen EÜR: die Summe aller Betriebe */
  saldo: Cents;
}

interface Zahlung {
  id: string;
  createdAt: string;
  aufhebt: string | null;
  z: Cents;
  datum: string;
  /** Kontoart und Jahr, bei (a) mit dem Zeitraum; null ohne Konto */
  konto: { art: "a" | "b" | "c"; jahr: number; monat: number } | null;
}

/** Alle Zuordnungen ans Finanzamt mit Buchungstag im Journal; Aufhebungen mit dem Konto ihres Originals */
async function zahlungen(q: Db | Tx): Promise<Zahlung[]> {
  const a = schema.allocations;
  const v = schema.vatReturns;
  const e = schema.journalEntries;
  const rows = await q
    .select({
      id: a.id,
      createdAt: a.createdAt,
      reversesId: a.reversesId,
      amount: a.amount,
      kind: a.kind,
      vatReturnId: a.vatReturnId,
      jahr: v.year,
      monat: v.month,
      taxYear: a.taxYear,
      datum: e.date,
    })
    .from(a)
    .innerJoin(e, and(eq(e.sourceType, "allocation"), eq(e.sourceId, a.id)))
    .leftJoin(v, eq(v.id, a.vatReturnId))
    .where(
      or(
        inArray(a.kind, ["ustVorauszahlung", "sondervorauszahlung"]),
        and(eq(a.kind, "steuer"), eq(a.taxType, "ust"), eq(a.taxItem, "steuer"), sql`${a.taxYear} is not null`),
      ),
    );
  // Zahlung ohne Bezug, die einen Posten genau trifft, gehört zu dessen Zeitraum (vatPostenStand)
  const ohneBezug = new Map((await ustvaPosten(q)).posten.flatMap((p) => p.zahlungen.filter((z) => z.ohneBezug).map((z) => [z.id, p] as const)));
  const konto = (r: (typeof rows)[number]): Zahlung["konto"] => {
    if (r.kind === "sondervorauszahlung") return { art: "b", jahr: Number(r.datum.slice(0, 4)), monat: 0 };
    if (r.kind === "steuer") return { art: "c", jahr: r.taxYear!, monat: 0 };
    const posten = ohneBezug.get(r.id);
    if (r.jahr !== null && r.monat !== null) return { art: "a", jahr: r.jahr, monat: r.monat };
    return posten ? { art: "a", jahr: posten.year, monat: posten.month } : null;
  };
  const originale = new Map(rows.filter((r) => !r.reversesId).map((r) => [r.id, konto(r)]));
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    aufhebt: r.reversesId,
    z: -r.amount,
    datum: r.datum,
    konto: r.reversesId ? (originale.get(r.reversesId) ?? null) : konto(r),
  }));
}

/** Das Journal und die Zeiträume eines Rechenlaufs: die Zahllast je Betrieb und Zeitraum rechnet Haben einmal */
function zahllastCache(q: Db | Tx, rueckfall: string) {
  const bekannt = new Map<string, Promise<Map<string, Cents>>>();
  return (period: VatPeriod): Promise<Map<string, Cents>> => {
    const schluessel = `${period.year}-${period.month}`;
    if (!bekannt.has(schluessel)) {
      bekannt.set(
        schluessel,
        betriebeUmsatzsteuer(period, q).then((bericht) => {
          const je = new Map<string, Cents>();
          // „KOST1 ohne Betrieb“ und „Ohne KOST1“ gehören zum Rückfall-Betrieb
          for (const g of bericht?.gruppen ?? []) {
            const betrieb = g.gruppe === GRUPPE_OHNE_BETRIEB || g.gruppe === GRUPPE_OHNE_KOST1 ? rueckfall : g.gruppe;
            je.set(betrieb, (je.get(betrieb) ?? 0) + g.zahllast);
          }
          return je;
        }),
      );
    }
    return bekannt.get(schluessel)!;
  };
}

const nachZeit = (a: Zahlung, b: Zahlung) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1);

/** Die Ereignisse eines Kontos in der Reihenfolge der Anteile; `soll` und `ziel` je nach den bis dahin kumulierten Zahlungen */
function ereignisse(liste: Zahlung[], soll: (kumuliert: Cents) => Cents, ziel: (soll: Cents) => Map<string, Cents>): UstZahlungEreignis[] {
  const sortiert = [...liste].sort(nachZeit);
  return sortiert.map((z, i) => {
    const s = soll(sortiert.slice(0, i + 1).reduce((summe, x) => summe + x.z, 0));
    return { id: z.id, createdAt: z.createdAt, aufhebt: z.aufhebt, z: z.z, soll: s, ziel: ziel(s) };
  });
}

export async function betriebeUstZahlungen(year: number, q: Db | Tx = db): Promise<BetriebeUstZahlungen | null> {
  if (!betriebeAktiv(await loadCompany(q))) return null;
  const betriebe = await listBetriebe(q);
  const rueckfall = betriebe.find((b) => b.isFallback)?.id;
  if (!rueckfall) return null;
  const ohneRueckfall = betriebe.filter((b) => !b.isFallback);
  const zahllast = zahllastCache(q, rueckfall);
  const frequenzen = await loadFrequencies(q);
  const zeitraeume = (jahr: number) => filingPeriodsOfYear(frequenzen, jahr);
  /** Summe der Zahllast je Betrieb über die Zeiträume eines Jahres */
  const jahresZahllast = async (jahr: number) => {
    const summe = new Map<string, Cents>();
    for (const period of zeitraeume(jahr)) for (const [b, z] of await zahllast(period)) summe.set(b, (summe.get(b) ?? 0) + z);
    return summe;
  };

  /** Die zuletzt abgegebene Voranmeldung des Zeitraums (bei Berichtigungen die berichtigte) */
  const anmeldung = async (period: VatPeriod) =>
    (await returnsForPeriod(period, q)).filter((r) => r.status === "sent").sort((a, b) => (b.sentAt?.getTime() ?? 0) - (a.sentAt?.getTime() ?? 0))[0];

  const alle = await zahlungen(q);
  const { herein, hinaus } = await euerVerschiebung(year, q);
  const imJahr = alle.filter((z) => herein.has(z.id) || (z.datum.startsWith(`${year}-`) && !hinaus.has(z.id)));

  /** Anteile aller Zahlungen der Konten des Jahres: erst Zeiträume (a) und Sondervorauszahlung (b), dann der Abschluss (c) */
  const anteileDesJahres = async (jahr: number) => {
    const anteile = new Map<string, Map<string, Cents>>();
    const dieses = alle.filter((z) => z.konto?.jahr === jahr);
    const letzter = zeitraeume(jahr).at(-1)?.month;
    // Anteile des Vorjahres: Zahllast je Betrieb gegenüber der Grundlage der Sondervorauszahlung (Kz 83 und Kz 39 der Anmeldungen)
    const vorjahr = async () => {
      const [vj, davor] = [await jahresZahllast(jahr - 1), await Promise.all(zeitraeume(jahr - 1).map(anmeldung))];
      return { vj, v: davor.reduce((s, m) => s + (m?.kz83 ?? 0) + (m?.kz39 ?? 0), 0) };
    };
    const sonder = dieses.filter((z) => z.konto!.art === "b");
    const vorjahresStand =
      sonder.length > 0 || (letzter !== undefined && ((await anmeldung({ year: jahr, month: letzter }))?.kz39 ?? 0) !== 0) ? await vorjahr() : null;
    const anteil = (b: string, betrag: Cents) => (vorjahresStand ? vorjahresAnteil(vorjahresStand.vj.get(b) ?? 0, vorjahresStand.v, betrag) : 0);
    const zeitraumZahlungen = dieses.filter((z) => z.konto!.art === "a");
    for (const monat of new Set(zeitraumZahlungen.map((z) => z.konto!.monat))) {
      const liste = zeitraumZahlungen.filter((z) => z.konto!.monat === monat);
      const z = await zahllast({ year: jahr, month: monat });
      const anrechnung = monat === letzter ? ((await anmeldung({ year: jahr, month: monat }))?.kz39 ?? 0) : 0;
      const ziel = new Map(ohneRueckfall.map((b) => [b.id, (z.get(b.id) ?? 0) - anteil(b.id, anrechnung)]));
      const soll = (await anmeldung({ year: jahr, month: monat }))?.kz83 ?? 0;
      for (const [id, a] of ustZahlungAnteile(
        ereignisse(
          liste,
          () => soll,
          () => ziel,
        ),
        rueckfall,
      ))
        anteile.set(id, a);
    }
    for (const [id, a] of ustZahlungAnteile(
      ereignisse(
        sonder,
        (k) => k,
        (soll) => new Map(ohneRueckfall.map((b) => [b.id, anteil(b.id, soll)])),
      ),
      rueckfall,
    ))
      anteile.set(id, a);
    const abschluss = dieses.filter((z) => z.konto!.art === "c");
    if (abschluss.length > 0) {
      const eigene = await jahresZahllast(jahr);
      // Eigene Jahressteuer minus alles, was dem Betrieb aus den Zeiträumen und der Sondervorauszahlung schon zugeordnet ist
      const ziel = new Map(
        ohneRueckfall.map((b) => [
          b.id,
          (eigene.get(b.id) ?? 0) - dieses.filter((z) => z.konto!.art !== "c").reduce((s, z) => s + (anteile.get(z.id)?.get(b.id) ?? 0), 0),
        ]),
      );
      for (const [id, a] of ustZahlungAnteile(
        ereignisse(
          abschluss,
          (k) => k,
          () => ziel,
        ),
        rueckfall,
      ))
        anteile.set(id, a);
    }
    return anteile;
  };

  const anteile = new Map<string, Map<string, Cents>>();
  for (const jahr of new Set(imJahr.flatMap((z) => (z.konto ? [z.konto.jahr] : [])))) {
    for (const [id, a] of await anteileDesJahres(jahr)) anteile.set(id, a);
  }
  // Ohne Konto trägt der Rückfall-Betrieb die ganze Zahlung
  for (const z of imJahr) if (!anteile.has(z.id)) anteile.set(z.id, new Map([[rueckfall, z.z]]));

  const zeilen = ustZeilenJeBetrieb(imJahr, anteile);
  const euer = await euerForYear(year, q);
  const euerBetrag = (key: string) => [...euer.einnahmen, ...euer.ausgaben].find((l) => l.key === key)?.amount ?? 0;
  const saldo = euerBetrag("gezahlteUst") - euerBetrag("erstatteteUst");
  const rest = saldo - imJahr.reduce((s, z) => s + z.z, 0);
  const eigene = await jahresZahllast(year);
  const kontoName = (z: Zahlung) =>
    !z.konto
      ? null
      : z.konto.art === "a"
        ? periodLabel({ year: z.konto.jahr, month: z.konto.monat })
        : `${z.konto.art === "b" ? "Sondervorauszahlung" : "Abschluss"} ${z.konto.jahr}`;
  return {
    year,
    zeilen: euerUstZeilen(year),
    saldo,
    betriebe: betriebe.map((b) => {
      const zeile = zeilen.get(b.id) ?? { gezahlt: 0, erstattet: 0 };
      const mitRest = b.isFallback ? { gezahlt: zeile.gezahlt + Math.max(rest, 0), erstattet: zeile.erstattet + Math.max(-rest, 0) } : zeile;
      return {
        gruppe: b.id,
        name: b.name,
        isFallback: b.isFallback,
        zahllast: eigene.get(b.id) ?? 0,
        ...mitRest,
        zahlungen: imJahr
          .flatMap((z) => {
            const betrag = anteile.get(z.id)?.get(b.id) ?? 0;
            return betrag === 0 ? [] : [{ id: z.id, datum: z.datum, konto: kontoName(z), betrag: z.z, anteil: betrag }];
          })
          .sort((x, y) => x.datum.localeCompare(y.datum) || x.id.localeCompare(y.id)),
      };
    }),
  };
}
