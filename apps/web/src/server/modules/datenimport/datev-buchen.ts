import {
  IST_NACH_ZAHLUNG,
  istForderungskonto,
  kalenderjahr,
  kennzahlenDerZeile,
  periodLabel,
  REVERSE_CHARGE_IN,
  type JournalZeile,
  type Kontenrahmen,
  wirtschaftsjahrZu,
} from "@haben/core";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { schema, type Tx } from "../../db/index.ts";
import { lockCash } from "../bank/index.ts";
import { periodReported } from "../buchhaltung/index.ts";
import { kleinunternehmerHistory, loadCompany, versteuerungForYear, wirtschaftsjahrEinstellung } from "../stammdaten/index.ts";
import { entryHash, importInTx, importPayloadHash, lockSource, type ExternalImportResult, type UebernommenerVorgang } from "./external-import.ts";
import type { ExternalImport, ExternalImportEntry, ExternalJournal } from "./external-schema.ts";
import { ExternalImportError, validateExternalImport } from "./external-validation.ts";

/*
 * Buchungen aus einem DATEV-Stapel ins Journal, für Oberfläche und Befehlszeile gleich: Was die Voranmeldung falsch
 * machte oder schon gemeldet ist, lehnt Haben ab. Geprüft werden nur neue Buchungen, damit ein zweiter Lauf derselben Datei
 * nach dem Abschluss des Jahres weiter „schon übernommen“ meldet.
 */

/** So viele Buchungen oder Zeiträume nennt eine Meldung */
const HOECHSTENS = 5;

type GeprueftesPaket = Awaited<ReturnType<typeof validateExternalImport>>;

const ohneOriginale = () => Promise.reject(new ExternalImportError("Ein DATEV-Stapel enthält keine Originale."));

export const datevPaketPruefen = (paket: ExternalImport): Promise<GeprueftesPaket> => validateExternalImport(paket, ohneOriginale);

export async function runDatevImport(actor: string, paket: ExternalImport): Promise<ExternalImportResult> {
  const geprueft = await datevPaketPruefen(paket);
  return withActor(actor, (tx) => bucheDatevPaket(tx, geprueft));
}

export async function bucheDatevPaket(tx: Tx, geprueft: GeprueftesPaket): Promise<ExternalImportResult> {
  const { parsed } = geprueft;
  await lockSource(tx, parsed.source);
  const buchungen = parsed.entries.filter((e) => e.kind === "journal");
  const bekannt = await tx
    .select({ externalId: schema.externalImports.externalId })
    .from(schema.externalImports)
    .where(and(eq(schema.externalImports.source, parsed.source), eq(schema.externalImports.kind, "journal")));
  const ids = new Set(bekannt.map((r) => r.externalId));
  const neu = buchungen.filter((e) => !ids.has(e.externalId));
  if (neu.length > 0) {
    // Sperren wie importInTx, aber schon vor den Prüfungen: Danach kommt keine Meldung und keine Firmenangabe mehr dazwischen
    await lockCash(tx);
    await tx.execute(sql`select haben_lock_audit_chain()`);
  }
  await schonGebuchteAblehnen(tx, parsed.source, neu);
  await steuerAblehnen(tx, parsed.kontenrahmen, neu);
  await gemeldeteAblehnen(tx, neu);
  await vorAbgeschlossenenAblehnen(tx, neu);
  return importInTx(tx, geprueft, (entry, alt) => gleichBisAufBeleglink(parsed, entry, alt));
}

/**
 * Der Beleglink kommt dazu, wenn jemand erst ohne und später mit Belegen exportiert; an der Buchung ändert er nichts. Mit dem
 * Beleglink von damals muss die gespeicherte Prüfsumme wieder herauskommen.
 */
function gleichBisAufBeleglink(paket: ExternalImport, entry: ExternalImportEntry, alt: UebernommenerVorgang): boolean {
  const neu = datevEvidenz(entry);
  const gebucht = datevEvidenz(alt.payload as unknown as ExternalImportEntry);
  if (neu && gebucht) {
    const wieGebucht = { ...entry, evidence: { ...entry.evidence, datev: { ...neu, beleglink: gebucht.beleglink } } } as ExternalImportEntry;
    if (entryHash(paket, wieGebucht) === alt.payloadHash) return true;
  }
  throw new ExternalImportError(
    `Buchung ${entry.externalId} ist endgültig gebucht und weicht von diesem Export ab, etwa bei Betrag, Konto oder Fall des § 13b. Haben ändert sie nicht mehr. Stimmt die Buchung nicht, korrigiere sie mit einer manuellen Buchung.`,
  );
}

const datevEvidenz = (entry: ExternalImportEntry) =>
  entry.kind === "journal" ? (entry.evidence as { datev?: Record<string, unknown> } | null | undefined)?.datev : undefined;

const nennen = (liste: readonly string[]) =>
  liste.length > HOECHSTENS ? `${liste.slice(0, HOECHSTENS).join(", ")} und ${liste.length - HOECHSTENS} weitere` : liste.join(", ");

const ohneJahr = (externalId: string) => externalId.replace(/^\d{4}\//, "");

/**
 * Dieselbe Buchung unter anderem Namen stünde sonst zweimal im Journal: unter einer anderen Quelle (`--quelle` ist frei
 * wählbar) oder mit einem anderen Jahr in der Kennung, wenn bei abweichendem Wirtschaftsjahr ein Teilzeitraum erst im
 * folgenden Kalenderjahr beginnt. Verglichen wird, was gebucht ist: Beleglink und Fall des § 13b können sich unterscheiden.
 */
async function schonGebuchteAblehnen(tx: Tx, source: string, neu: readonly ExternalJournal[]): Promise<void> {
  if (neu.length === 0) return;
  const x = schema.externalImports;
  const gebucht = await tx
    .select({ source: x.source, externalId: x.externalId, payload: x.payload })
    .from(x)
    .where(
      and(
        eq(x.kind, "journal"),
        inArray(
          sql`regexp_replace(${x.externalId}, '^[0-9]{4}/', '')`,
          neu.map((e) => ohneJahr(e.externalId)),
        ),
      ),
    );
  const inhalt = (externalId: string, { date, lines }: Pick<ExternalJournal, "date" | "lines">) =>
    importPayloadHash([ohneJahr(externalId), date, lines.map((z) => [z.account, z.debit, z.credit])]);
  const neue = new Set(neu.map((e) => inhalt(e.externalId, e)));
  const doppelt = gebucht.filter((r) => neue.has(inhalt(r.externalId, r.payload as unknown as ExternalJournal)));
  if (doppelt.length === 0) return;
  const andere = doppelt.find((r) => r.source !== source);
  const liste = nennen(doppelt.map((r) => r.externalId));
  throw new ExternalImportError(
    andere
      ? `Diese Buchungen stehen schon unter der Quelle „${andere.source}“ im Journal: ${liste}. Ein zweites Mal gebucht, zählten sie doppelt.`
      : `Diese Buchungen stehen schon mit einem anderen Jahr in der Kennung im Journal: ${liste}. Ein zweites Mal gebucht, zählten sie doppelt. Exportiere ab dem Beginn des Wirtschaftsjahres oder nur den Zeitraum, der noch fehlt.`,
  );
}

const RC_CODES: ReadonlySet<string> = new Set(Object.values(REVERSE_CHARGE_IN).map((f) => f.code));

/**
 * Ist-Versteuerung (§ 20 UStG): Ein Verkauf auf Ziel zählt erst mit der Zahlung, und zwar mit der Bemessungsgrundlage an der
 * Zahlung (kennzahlenAusJournalJeGruppe in @haben/core). Die Zahlungen des Stapels nennen keine, der Umsatz käme nie in Kz 81
 * oder 86. Kleinunternehmer (§ 19 UStG) weisen keine Umsatzsteuer aus und ziehen keine Vorsteuer ab; die Steuer nach § 13b
 * schulden sie trotzdem (Abs. 5).
 */
async function steuerAblehnen(tx: Tx, kontenrahmen: Kontenrahmen, neu: readonly ExternalJournal[]): Promise<void> {
  const kleinunternehmerAm = await kleinunternehmerHistory(tx);
  const alsKleinunternehmer = neu.filter((e) => kleinunternehmerAm(e.date) && e.lines.some((z) => z.taxCode !== null));
  const eigeneSteuer = alsKleinunternehmer.filter((e) => e.lines.every((z) => z.taxCode === null || RC_CODES.has(z.taxCode)));
  if (alsKleinunternehmer.length > 0 && eigeneSteuer.length === alsKleinunternehmer.length)
    throw new ExternalImportError(
      `Als Kleinunternehmer schuldest du die Steuer nach § 13b UStG, aber ohne Vorsteuerabzug. Der Stapel zieht sie als Vorsteuer wieder ab, so übernimmt Haben ihn nicht: ${nennen(eigeneSteuer.map((e) => e.externalId))}. Erfasse diese Rechnungen als Belege.`,
    );
  if (alsKleinunternehmer.length > 0)
    throw new ExternalImportError(
      `Laut Firmendaten bist du Kleinunternehmer, der Stapel bucht aber Umsatz- oder Vorsteuer: ${nennen(alsKleinunternehmer.map((e) => e.externalId))}. Bitte zuerst die Firmendaten prüfen.`,
    );
  const istJahre = new Set<number>();
  for (const jahr of new Set(neu.map((e) => kalenderjahr(e.date)))) if ((await versteuerungForYear(jahr, tx)) === "ist") istJahre.add(jahr);
  const aufZiel = neu.filter((e) => istJahre.has(kalenderjahr(e.date)) && umsatzAufZiel(kontenrahmen, e.lines));
  if (aufZiel.length > 0)
    throw new ExternalImportError(
      `Bei Ist-Versteuerung lassen sich Umsätze über ein Debitorenkonto nicht übernehmen: ${nennen(aufZiel.map((e) => e.externalId))}. Sie zählen erst mit der Zahlung, und der Stapel sagt nicht, welche Zahlung zu welchem Umsatz gehört. In der Voranmeldung fehlten sie. Gebucht wird nichts; archivieren lässt sich der Export trotzdem.`,
    );
}

function umsatzAufZiel(kontenrahmen: Kontenrahmen, zeilen: readonly JournalZeile[]): boolean {
  return (
    zeilen.some((z) => istForderungskonto(kontenrahmen, z.account)) &&
    zeilen.some((z) => z.basis == null && kennzahlenDerZeile(kontenrahmen, z).some(({ feld }) => IST_NACH_ZAHLUNG.has(feld)))
  );
}

/** Eine gesendete oder vermerkte Meldung und ein abgeschlossenes Jahr änderten sich nachträglich, ohne dass es jemand merkt */
async function gemeldeteAblehnen(tx: Tx, neu: readonly ExternalJournal[]): Promise<void> {
  const monate = [...new Set(neu.map((e) => e.date.slice(0, 7)))].sort();
  const gemeldet: string[] = [];
  for (const monat of monate) if (await periodReported(tx, `${monat}-01`)) gemeldet.push(monat);
  if (gemeldet.length === 0) return;
  const namen = gemeldet.map((m) => periodLabel({ year: kalenderjahr(`${m}-01`), month: Number(m.slice(5, 7)) }));
  throw new ExternalImportError(
    `In Haben schon gemeldet oder abgeschlossen: ${nennen(namen)}. Dorthin bucht der Import nichts mehr, sonst wichen die Bücher von der Meldung ab.`,
  );
}

/** Der Vortrag aus den Vorjahren steht in der festgeschriebenen Bilanz: Eine Buchung in ein früheres Jahr änderte sie */
async function vorAbgeschlossenenAblehnen(tx: Tx, neu: readonly ExternalJournal[]): Promise<void> {
  if (neu.length === 0) return;
  const einstellung = wirtschaftsjahrEinstellung(await loadCompany(tx));
  const jahre = neu.map((e) => wirtschaftsjahrZu(e.date, einstellung).jahr);
  const c = schema.yearClosings;
  const abgeschlossen = await tx
    .select({ year: c.year })
    .from(c)
    .where(
      gte(
        c.year,
        jahre.reduce((a, b) => Math.min(a, b)),
      ),
    )
    .orderBy(c.year);
  const letztes = abgeschlossen.at(-1)?.year;
  if (letztes === undefined) return;
  const davor = neu.filter((_, i) => jahre[i]! <= letztes).map((e) => e.externalId);
  throw new ExternalImportError(
    `Das Geschäftsjahr ${nennen(abgeschlossen.map((r) => String(r.year)))} ist schon abgeschlossen. Buchungen in ein früheres Jahr änderten über den Vortrag seine Bilanz: ${nennen(davor)}. Gebucht wird nichts; archivieren lässt sich der Export trotzdem.`,
  );
}
