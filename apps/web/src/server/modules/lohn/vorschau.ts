import {
  type Bundesland,
  einzugsstelle,
  LOHN_KONTEN,
  monatsgrenzen,
  type Cents,
  type LohnAnteil,
  type LohnLauf,
  type LohnLuecke,
  type LstaTurnus,
} from "@haben/core";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { gebuchteAbrechnungen, lohnverbindlichkeitSaldo, ohneAlteEntwuerfe } from "./buchung.ts";
import { turnusDesJahres } from "./anmeldung-turnus.ts";
import { hasEmployees } from "./employees.ts";
import { externeFuerVorschau, stelleFuer } from "./extern.ts";
import { berechne } from "./payroll.ts";

/*
 * Lohn für die Liquiditätsvorschau (#1381): neutrale Daten ohne Namen, die `lohnPosten` und `lohnAbgabenPosten` in
 * @haben/core zu Posten machen: Auszahlung, Lohnsteuer und Beiträge je Abrechnung, die Salden der drei
 * Verbindlichkeitskonten und der Anmeldungszeitraum der Lohnsteuer je Jahr.
 */

/**
 * Für den Schalter „Lohn in der Liquiditätsvorschau“: `gebucht`, wenn mindestens eine nicht stornierte Abrechnung
 * festgeschrieben oder eine externe gebucht ist (#2159; dann steht der Lohn in Haben auf den Lohnkonten);
 * `mitarbeiter`, wenn es welche gibt
 */
export async function lohnStand(): Promise<{ gebucht: boolean; mitarbeiter: boolean }> {
  const [[festgeschrieben], [extern], mitarbeiter] = await Promise.all([
    db
      .select({ id: schema.payslips.id })
      .from(schema.payslips)
      .leftJoin(schema.payslipCancellations, eq(schema.payslipCancellations.payslipId, schema.payslips.id))
      .where(and(isNotNull(schema.payslips.lockedAt), isNull(schema.payslipCancellations.id)))
      .limit(1),
    db
      .select({ id: schema.externalPayslips.id })
      .from(schema.externalPayslips)
      .leftJoin(schema.externalPayslipCancellations, eq(schema.externalPayslipCancellations.externalPayslipId, schema.externalPayslips.id))
      .where(isNull(schema.externalPayslipCancellations.id))
      .limit(1),
    hasEmployees(),
  ]);
  return { gebucht: festgeschrieben !== undefined || extern !== undefined, mitarbeiter };
}

export interface LohnVorschau {
  /** Saldo der Lohnverbindlichkeit (SKR03 1740, SKR04 3720), Haben − Soll */
  saldo: Cents;
  /** Saldo der Verbindlichkeiten aus Lohn- und Kirchensteuer (SKR03 1741, SKR04 3730) */
  saldoLohnsteuer: Cents;
  /** Saldo der Verbindlichkeiten im Rahmen der sozialen Sicherheit (SKR03 1742, SKR04 3740) */
  saldoSozialversicherung: Cents;
  /** Anmeldungszeitraum der Lohnsteuer je Jahr, wie ihn die Lohnsteuer-Anmeldung nimmt */
  lstTurnus: Record<number, LstaTurnus>;
  laeufe: LohnLauf[];
  anteile: LohnAnteil[];
  luecken: LohnLuecke[];
}

const nummer = (jahr: number, monat: number) => jahr * 12 + monat - 1;

/** Jahr und Monat vom Vormonat von `heute` bis zum Monat von `bis` */
function monate(heute: string, bis: string): { jahr: number; monat: number }[] {
  const liste: { jahr: number; monat: number }[] = [];
  const ende = nummer(Number(bis.slice(0, 4)), Number(bis.slice(5, 7)));
  for (let n = nummer(Number(heute.slice(0, 4)), Number(heute.slice(5, 7))) - 1; n <= ende; n++) liste.push({ jahr: Math.floor(n / 12), monat: (n % 12) + 1 });
  return liste;
}

/**
 * Anmeldungszeitraum je Jahr, in das ein offener Zahltag fallen kann: vom Vorjahr von heute (Lohn im Dezember, Frist im
 * Januar) bis zum Ende des Horizonts; ein späterer Zahltag hat seine Frist erst danach. Ältere Zeiträume sind längst
 * fällig; für sie gilt monatlich.
 */
async function turnusJe(heute: string, bis: string): Promise<Record<number, LstaTurnus>> {
  const turnus: Record<number, LstaTurnus> = {};
  // Nacheinander: jede Abfrage stellt mehrere, gleichzeitig belegten sie den Pool
  for (let jahr = Number(heute.slice(0, 4)) - 1; jahr <= Number(bis.slice(0, 4)); jahr++) turnus[jahr] = (await turnusDesJahres(jahr)).turnus;
  return turnus;
}

/** Nicht stornierte Abrechnungen mit dem, was die Vorschau braucht; ohne Namen und PDF */
function abrechnungenOhneStorno() {
  const p = schema.payslips;
  return db
    .select({
      id: p.id,
      employeeId: p.employeeId,
      jahr: p.year,
      monat: p.month,
      zahltag: p.zahltag,
      auszahlung: p.auszahlung,
      lohnsteuer: sql<number>`${p.lohnsteuer} + ${p.soli} + ${p.kirchensteuer}`.mapWith(Number),
      sozialversicherung: sql<number>`${p.svArbeitnehmer} + ${p.svArbeitgeber}`.mapWith(Number),
      mitarbeiter: p.mitarbeiter,
      brutto: p.brutto,
      monatsgehalt: sql<number>`(${p.mitarbeiter} -> 'lohn' ->> 'monatsgehalt')::bigint`.mapWith(Number),
      festgeschrieben: sql<boolean>`${p.lockedAt} is not null`,
    })
    .from(p)
    .leftJoin(schema.payslipCancellations, eq(schema.payslipCancellations.payslipId, p.id))
    .where(and(isNull(schema.payslipCancellations.id), ohneAlteEntwuerfe()));
}

type Abrechnung = Awaited<ReturnType<typeof abrechnungenOhneStorno>>[number];
type Extern = Awaited<ReturnType<typeof externeFuerVorschau>>[number];
type Mitarbeiter = typeof schema.employees.$inferSelect;

/**
 * Ein ganzer Monat ohne Abrechnung: aus den Stammdaten gerechnet, sonst die letzte Abrechnung mit dem regulären
 * Monatsgehalt oder der letzte extern gebuchte laufende Lohn fortgeschrieben (eine mit anderem Entgelt, etwa einer
 * Einmalzahlung, nicht), sonst eine Lücke
 */
function ohneAbrechnung(
  e: Mitarbeiter,
  jahr: number,
  monat: number,
  abrechnungen: Abrechnung[],
  externe: Extern[],
  land: Bundesland | null,
): LohnAnteil | LohnLuecke {
  const stelle = stelleFuer(e);
  const intern = e.art !== "beschaeftigt" && e.art !== "extern";
  const r = intern && land ? berechne(e, jahr, monat, land) : null;
  if (r?.ok) {
    const lohnsteuer = r.lohnsteuer + r.soli + r.kirchensteuer;
    return {
      jahr,
      monat,
      betrag: r.auszahlung,
      herkunft: "gerechnet",
      lohnsteuer,
      sozialversicherung: r.sv.arbeitnehmer + r.sv.arbeitgeber,
      einzugsstelle: stelle,
    };
  }
  const letzte = [
    ...abrechnungen.filter((a) => intern && a.employeeId === e.id && a.mitarbeiter.lohn.art !== "beschaeftigt" && a.brutto === a.monatsgehalt),
    ...externe.filter((x) => x.employeeId === e.id && x.art === e.art && x.bezug === "laufend"),
  ]
    .filter((a) => nummer(a.jahr, a.monat) < nummer(jahr, monat))
    .sort((a, b) => nummer(b.jahr, b.monat) - nummer(a.jahr, a.monat))[0];
  if (!letzte) return { jahr, monat, grund: "unbekannt", einzugsstelle: stelle };
  const { auszahlung: betrag, lohnsteuer, sozialversicherung } = letzte;
  return { jahr, monat, betrag, herkunft: "fortgeschrieben", lohnsteuer, sozialversicherung, einzugsstelle: stelle };
}

/**
 * Was die Vorschau bis `bis` braucht: alle nicht stornierten Abrechnungen, eigene und externe (gebuchte für die Zuordnung der Salden), die
 * Läufe und für die Monate vom Vormonat bis zum Ende des Horizonts je Beschäftigtem ohne Abrechnung den Betrag aus den
 * Stammdaten (`ohneAbrechnung`). Welcher Monat in den Horizont fällt, entscheiden erst Zahltag und Termine im Kern.
 */
export async function lohnVorschau(heute: string, bis: string): Promise<LohnVorschau> {
  const company = await loadCompany();
  const konten = LOHN_KONTEN[company.kontenrahmen];
  const saldo = await lohnverbindlichkeitSaldo(db, konten.verbLohn, company.kontenrahmen);
  const saldoLohnsteuer = await lohnverbindlichkeitSaldo(db, konten.verbLohnsteuer, company.kontenrahmen);
  const saldoSozialversicherung = await lohnverbindlichkeitSaldo(db, konten.verbSv, company.kontenrahmen);
  const [laeufe, abrechnungen, employees, externe] = await Promise.all([
    db.select({ jahr: schema.payrollRuns.year, monat: schema.payrollRuns.month, zahltag: schema.payrollRuns.zahltag }).from(schema.payrollRuns),
    abrechnungenOhneStorno(),
    db.select().from(schema.employees),
    externeFuerVorschau(),
  ]);
  const gebucht = await gebuchteAbrechnungen(abrechnungen.filter((a) => a.festgeschrieben).map((a) => a.id));

  const anteile: LohnAnteil[] = abrechnungen.map((a) => ({
    jahr: a.jahr,
    monat: a.monat,
    betrag: a.auszahlung,
    herkunft: gebucht.has(a.id) ? "gebucht" : a.festgeschrieben ? "festgeschrieben" : "entwurf",
    zahltag: a.zahltag,
    lohnsteuer: a.lohnsteuer,
    sozialversicherung: a.sozialversicherung,
    // Bereits gebuchte Beiträge bleiben der damaligen Krankenkasse zugeordnet.
    einzugsstelle:
      a.mitarbeiter.lohn.art === "beschaeftigt"
        ? { art: "krankenkasse", name: a.mitarbeiter.krankenkasse, betriebsnummer: a.mitarbeiter.krankenkasseBetriebsnummer }
        : einzugsstelle(a.mitarbeiter),
  }));
  // Extern gebucht (#2159) wie eine gebuchte Abrechnung, damit der Saldo ihr gehört; Zahltag ist das Buchungsdatum
  for (const x of externe) {
    anteile.push({
      jahr: x.jahr,
      monat: x.monat,
      betrag: x.auszahlung,
      herkunft: "gebucht",
      zahltag: monatsgrenzen(x.jahr, x.monat).letzter,
      lohnsteuer: x.lohnsteuer,
      sozialversicherung: x.sozialversicherung,
      einzugsstelle: x.einzugsstelle,
    });
  }
  const externLaufend = (id: string, jahr: number, monat: number) =>
    externe.some((x) => x.employeeId === id && x.jahr === jahr && x.monat === monat && x.bezug === "laufend");
  const luecken: LohnLuecke[] = [];
  for (const { jahr, monat } of monate(heute, bis)) {
    const { erster, letzter } = monatsgrenzen(jahr, monat);
    for (const e of employees) {
      if (e.eintritt > letzter || (e.austritt !== null && e.austritt < erster)) continue;
      if (abrechnungen.some((a) => a.employeeId === e.id && a.jahr === jahr && a.monat === monat) || externLaufend(e.id, jahr, monat)) continue;
      if (e.eintritt > erster || (e.austritt !== null && e.austritt < letzter)) {
        luecken.push({ jahr, monat, grund: "teilmonat", einzugsstelle: stelleFuer(e) });
        continue;
      }
      const ergebnis = ohneAbrechnung(e, jahr, monat, abrechnungen, externe, company.bundesland);
      if ("grund" in ergebnis) luecken.push(ergebnis);
      else anteile.push(ergebnis);
    }
  }
  // Eine Sonderzahlung (mehr als das Monatsgehalt, oder extern ein sonstiger Bezug) im selben Monat des Vorjahres kommt
  // womöglich wieder; abgerechnet zählt sie schon
  const sonder = (jahr: number, monat: number) =>
    abrechnungen.some((a) => a.jahr === jahr && a.monat === monat && a.brutto > a.monatsgehalt) ||
    externe.some((x) => x.jahr === jahr && x.monat === monat && x.bezug === "sonstig");
  for (const { jahr, monat } of monate(heute, bis)) {
    if (sonder(jahr - 1, monat) && !sonder(jahr, monat)) luecken.push({ jahr, monat, grund: "sonderzahlung" });
  }
  return { saldo, saldoLohnsteuer, saldoSozialversicherung, lstTurnus: await turnusJe(heute, bis), laeufe, anteile, luecken };
}
