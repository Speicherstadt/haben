import { type Bundesland, MONTHS, monatsgrenzen } from "@haben/core";
import { and, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import type { LohnVermerk } from "../../db/schema.ts";
import { berechne, externeImJahr, gebuchteAbrechnungen, laufenderLohnFehlt, vermerkImMonat, ohneAlteEntwuerfe, type Employee } from "../lohn/index.ts";
import type { AbschlussHinweis } from "./abschluss.ts";

type Abrechnung = { year: number; month: number; lockedAt: Date | null; storno: string | null; gebucht: boolean };
const zeitraum = (p: { year: number; month: number }) => p.year * 12 + p.month;

/**
 * Kann „Monat abrechnen“ den Monat rechnen? Derselbe Rechenweg, einschließlich Statusfeststellung und fehlender
 * Jahreswerte; dazu muss die Person im Monat beschäftigt sein.
 */
function rechenbar(e: Employee, year: number, month: number, land: Bundesland | null): { ok: true } | { ok: false; meldung: string } {
  const { erster, letzter } = monatsgrenzen(year, month);
  if (e.eintritt > letzter || (e.austritt && e.austritt < erster)) return { ok: false, meldung: "Im Monat nicht beschäftigt." };
  if (!land) return { ok: false, meldung: "In den Firmendaten fehlt das Bundesland." };
  const r = berechne(e, year, month, land);
  return r.ok ? { ok: true } : { ok: false, meldung: r.meldung };
}

const monatsname = (m: string) => `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

/** Hinweis statt Sperre für die Monate eines Vermerks „kein Lohn in Haben“ (Entscheidung des Maintainers zu #2100) */
function vermerkHinweis(name: string, v: LohnVermerk, monate: string[]): AbschlussHinweis {
  const zeitraum = v.bis ? `${monatsname(v.von)} bis ${monatsname(v.bis)}` : `ab ${monatsname(v.von)}`;
  const text =
    v.grund === "extern"
      ? `${name} für Monat ${monate.join(", ")} laut Vermerk extern abgerechnet (${zeitraum}), in Haben nicht gebucht; hier nicht geprüft.`
      : `${name} für Monat ${monate.join(", ")} laut Vermerk ruhend, ohne Lohn (${zeitraum}).`;
  return { tone: "hinweis", text };
}

/**
 * Entscheidung in #2120: https://github.com/Speicherstadt/haben/issues/2120#issuecomment-7258177268. Ein Monat mit
 * gebuchtem externem laufendem Lohn (#2159) ist erledigt; eine Abrechnung von Haben kann es daneben nicht geben (Datenbank-Trigger).
 * Ein extern gebuchter sonstiger Bezug allein erledigt den Monat nicht: Haben kann ihn daneben nicht selbst rechnen, also
 * fehlt im Beschäftigungsmonat ohne Vermerk der laufende Lohn, außer bei reiner Tantieme (#2159).
 */
function hinweiseProPerson(
  e: Employee,
  year: number,
  land: Bundesland | null,
  slips: Abrechnung[],
  externe: { month: number; bezug: string }[],
): AbschlussHinweis[] {
  // Auch stornierte Festschreibungen markieren den Beginn; ein Storno macht frühere Haben-Monate nicht extern.
  const beginn = Math.min(...slips.filter((p) => p.lockedAt).map(zeitraum));
  const fehlend: string[] = [];
  const ungebucht: string[] = [];
  const extern: string[] = [];
  const gebuchtExtern: string[] = [];
  const ohneLaufend: string[] = [];
  const issues: AbschlussHinweis[] = [];
  const vermerkt = new Map<LohnVermerk, string[]>();
  const vermerken = (v: LohnVermerk, mm: string) => vermerkt.set(v, [...(vermerkt.get(v) ?? []), mm]);
  const name = `${e.vorname} ${e.nachname}: Lohn ${year}`;
  for (let month = 1; month <= 12; month++) {
    const mm = String(month).padStart(2, "0");
    const externImMonat = externe.filter((x) => x.month === month);
    if (externImMonat.some((x) => x.bezug === "laufend")) {
      gebuchtExtern.push(mm);
      continue;
    }
    // Ohne gültige Haben-Abrechnung im Monat ersetzt der Vermerk die Sperre; Entwürfe und Ungebuchtes sperren weiter.
    const vermerk = vermerkImMonat(e, year, month);
    if (externImMonat.length) {
      if (vermerk) {
        const grund = vermerk.grund === "extern" ? "extern abgerechnet" : "ruhend";
        issues.push({ tone: "hinweis", text: `${name} für Monat ${mm}, sonstiger Bezug extern gebucht. Für den laufenden Lohn gilt der Vermerk „${grund}“.` });
      } else if (laufenderLohnFehlt(e, year, month)) ohneLaufend.push(mm);
      else gebuchtExtern.push(mm);
      continue;
    }
    const vorhanden = slips.filter((p) => p.year === year && p.month === month);
    if (vorhanden.length) {
      const aktuell = vorhanden.filter((p) => !p.storno);
      if (aktuell.length === 0 && vermerk) vermerken(vermerk, mm);
      else if (aktuell.length === 0) {
        // Storno ohne Ersatz: sperrt nur, solange Haben den Monat rechnen kann (Entscheidung des Maintainers zu #2100)
        const r = rechenbar(e, year, month, land);
        if (r.ok) fehlend.push(mm);
        else issues.push({ tone: "hinweis", text: `${name}, Monat ${mm}: storniert ohne Ersatz. ${r.meldung} Externe Abrechnung prüfen.` });
      } else if (aktuell.length !== 1 || !aktuell[0]?.lockedAt) fehlend.push(mm);
      else if (!aktuell[0].gebucht) ungebucht.push(mm);
      continue;
    }
    const { erster, letzter } = monatsgrenzen(year, month);
    if (e.eintritt > letzter || (e.austritt && e.austritt < erster)) continue;
    if (vermerk) {
      vermerken(vermerk, mm);
      continue;
    }
    if (zeitraum({ year, month }) < beginn) {
      extern.push(mm);
      continue;
    }
    const r = rechenbar(e, year, month, land);
    if (r.ok) fehlend.push(mm);
    else issues.push({ tone: "hinweis", text: `${name}, Monat ${mm}: ${r.meldung} Externe Abrechnung prüfen.` });
  }
  for (const [v, monate] of vermerkt) issues.push(vermerkHinweis(name, v, monate));
  if (gebuchtExtern.length) issues.push({ tone: "hinweis", text: `${name} für Monat ${gebuchtExtern.join(", ")} extern abgerechnet und gebucht.` });
  if (extern.length) {
    issues.unshift({ tone: "hinweis", text: `${name} für Monat ${extern.join(", ")} gilt als extern; die externe Abrechnung ist hier nicht geprüft.` });
  }
  if (ohneLaufend.length) {
    issues.unshift({
      tone: "fehler",
      text: `${name} für Monat ${ohneLaufend.join(", ")}: extern ist nur ein sonstiger Bezug gebucht, der laufende Lohn fehlt. Die Abrechnung des Lohnbüros für den Monat ebenfalls extern buchen.`,
    });
  }
  if (fehlend.length) issues.unshift({ tone: "fehler", text: `${name} fehlt oder ist noch nicht endgültig für Monat ${fehlend.join(", ")}.` });
  if (ungebucht.length) {
    issues.unshift({
      tone: "fehler",
      text: `${name} für Monat ${ungebucht.join(", ")} ist festgeschrieben, aber noch nicht gebucht. Lohnabrechnung nachbuchen.`,
    });
  }
  return issues;
}

/** Offene Haben-Abrechnungen sperren; externe, vermerkte und nicht abrechenbare Beschäftigungsmonate bleiben Hinweise. */
export async function lohnAbschlussHinweise(year: number, land: Bundesland | null, q: Db | Tx): Promise<AbschlussHinweis[]> {
  const e = schema.employees;
  const p = schema.payslips;
  const c = schema.payslipCancellations;
  const employees = await q
    .select()
    .from(e)
    .where(
      or(
        and(lte(e.eintritt, `${year}-12-31`), or(isNull(e.austritt), gte(e.austritt, `${year}-01-01`))),
        // Bestehende Entwürfe und Stornos dürfen durch nachträglich geänderte Beschäftigungsdaten nicht verschwinden.
        inArray(e.id, q.select({ id: p.employeeId }).from(p).where(eq(p.year, year))),
        // Externe Abrechnungen auch nach dem Austritt, etwa eine Tantieme
        inArray(e.id, q.select({ id: schema.externalPayslips.employeeId }).from(schema.externalPayslips).where(eq(schema.externalPayslips.year, year))),
      ),
    );
  if (!employees.length) return [];
  const slips = await q
    .select({ id: p.id, employeeId: p.employeeId, year: p.year, month: p.month, lockedAt: p.lockedAt, storno: c.id })
    .from(p)
    .leftJoin(c, eq(c.payslipId, p.id))
    .where(
      and(
        lte(p.year, year),
        ohneAlteEntwuerfe(),
        inArray(
          p.employeeId,
          employees.map((e) => e.id),
        ),
      ),
    );
  // Altbestand vor der automatischen Lohnbuchung ist festgeschrieben, muss aber vor der Jahressperre nachgebucht werden.
  const gebucht = await gebuchteAbrechnungen(
    slips.map((p) => p.id),
    q,
  );
  const externe = await externeImJahr(year, q);
  return employees.flatMap((e) =>
    hinweiseProPerson(
      e,
      year,
      land,
      slips.filter((p) => p.employeeId === e.id).map((p) => ({ ...p, gebucht: gebucht.has(p.id) })),
      externe.filter((x) => x.employeeId === e.id),
    ),
  );
}
