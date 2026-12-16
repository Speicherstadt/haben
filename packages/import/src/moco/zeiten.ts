import { type ImportedTimeResult, isRealDate, MAX_TIME_MINUTES } from "../zeiten.ts";
import { mocoCents } from "./map.ts";
import type { MocoActivity, MocoProject } from "./types.ts";

/*
 * Offene Zeiten aus MOCO (GET /activities?billable=true&billed=false, GET /projects) als Zeiteinträge von Haben, wie
 * beim Umzug aus FastBill. Haben kennt keine Mitarbeiter und keine Projekte: Mitarbeiter und Leistung kommen in die
 * Tätigkeit („Anna Muster: Konzept – Startseite“), der Projektname als Text. Der Satz kommt von der Zeit selbst; MOCO
 * setzt ihn je nach Abrechnungsart des Projekts aus Projekt, Leistung oder Mitarbeiter.
 */

const text = (value: unknown) => (value == null ? "" : String(value).trim());
const idOrNull = (value: unknown) => text(value) || null;
const minutesOf = (seconds: unknown) => {
  const n = Number(text(seconds));
  return Number.isFinite(n) ? Math.round(n / 60) : 0;
};

/** Zeit hängt noch an einer Rechnung in MOCO, auch wenn billed noch nicht gesetzt ist */
export const isMocoActivityBilled = (a: MocoActivity) => Boolean(a.billed) || idOrNull(a.invoice_id) !== null;

export function mapMocoActivity(a: MocoActivity, projects: ReadonlyMap<string, MocoProject>): ImportedTimeResult {
  const timeId = text(a.id);
  const customerId = idOrNull(a.customer?.id);
  const fail = (reason: string): ImportedTimeResult => ({ ok: false, timeId, customerId, reason });
  const workedOn = text(a.date).slice(0, 10);
  if (!isRealDate(workedOn)) return fail("Kein Datum.");
  if (text(a.timer_started_at)) return fail("Der Timer läuft noch; stoppe ihn in MOCO.");
  const billable = minutesOf(a.seconds);
  if (billable < 1) return fail("Keine abrechenbare Dauer.");
  if (billable > MAX_TIME_MINUTES) return fail(`Abrechenbare Dauer ${billable} Minuten, Haben nimmt höchstens 24 Stunden je Eintrag.`);
  const worked = minutesOf(a.worked_seconds);
  const minutes = worked >= 1 ? worked : billable;
  if (minutes > MAX_TIME_MINUTES) return fail(`Dauer ${minutes} Minuten, Haben nimmt höchstens 24 Stunden je Eintrag.`);
  const projectId = text(a.project?.id);
  const project = projects.get(projectId);
  // Ohne Projekt keine Prüfung auf Festpreis und Währung: lieber ablehnen als eine Pauschale nach Stunden abrechnen
  if (projectId && !project) return fail("Projekt in MOCO nicht gefunden; prüfe, ob der API-Schlüssel dieses Projekt sehen darf.");
  if (project?.fixed_price) return fail("Festpreisprojekt: MOCO rechnet es über das Budget ab, nicht nach Stunden.");
  const currency = text(project?.currency).toUpperCase() || "EUR";
  if (currency !== "EUR") return fail(`Projekt in ${currency}: Haben rechnet Zeiten nur in Euro ab.`);
  const who = [text(a.user?.firstname), text(a.user?.lastname)].filter(Boolean).join(" ");
  const what = [text(a.task?.name), text(a.description)].filter(Boolean).join(" – ");
  // 0 heißt in MOCO „kein Satz hinterlegt“, nicht „kostenlos“ (kostenlose Zeiten sind nicht abrechenbar): dann gilt der Satz des Kunden
  const rate = mocoCents(a.hourly_rate);
  return {
    ok: true,
    time: {
      timeId,
      customerId,
      workedOn,
      minutes,
      billableMinutes: billable === minutes ? null : billable,
      nonBillable: false,
      description: (who && what ? `${who}: ${what}` : who || what).slice(0, 2000),
      project: text(project?.name ?? a.project?.name).slice(0, 200),
      hourlyRateCents: rate > 0 ? rate : undefined,
    },
  };
}
