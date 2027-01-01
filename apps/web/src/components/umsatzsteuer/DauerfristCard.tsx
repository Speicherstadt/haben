import { formatEuro, periodLabel, periodsLabel } from "@haben/core";
import { ELSTER_KIND_LABEL } from "../../lib/elster.ts";
import { formatDate } from "../../lib/format.ts";
import { ElsterSubmit, type ElsterSetup } from "../ElsterSubmit.tsx";
import { ERST_KLAEREN, UebermittlungKlaeren } from "../UebermittlungKlaeren.tsx";
import { HistoryList, outcomeError, outcomeStatus, outcomeTicket } from "../HistoryList.tsx";
import { Field } from "../Field.tsx";
import { BETRAG_NAME, betragFehler, spaetererBeginn, useDauerfristFormular, type DauerfristFormular, type Overview } from "./dauerfrist-formular.ts";
import { DauerfristVonHand } from "./DauerfristVonHand.tsx";

/**
 * Wie der Vorschlag zustande kommt. Fehlen gesendete Voranmeldungen des Vorjahres, etwa die für Dezember, die mit der
 * Verlängerung erst mit der Sondervorauszahlung fällig ist, oder die vor dem Wechsel zu Haben, ist er unvollständig, und
 * die Karte nennt die Zeiträume (#2789). Ist gar keine da, gibt es keinen Betrag, nur die Zeiträume.
 */
function vorschlagHinweis(vorschlag: NonNullable<Overview["vorschlag"]>, year: number): string {
  const nachholen = `ohne gesendete Voranmeldung: ${periodsLabel(vorschlag.fehlend)}. Sende oder vermerke sie, sonst trägst du den Betrag mit ihren Vorauszahlungen selbst ein.`;
  if (vorschlag.betrag === null) return `Kein Vorschlag, ${nachholen}`;
  const hochgerechnet = vorschlag.months < 12 ? `, hochgerechnet von ${vorschlag.months === 1 ? "einem Monat" : `${vorschlag.months} Monaten`}` : "";
  const anzahl = vorschlag.periods === 1 ? "einer gesendeten Voranmeldung" : `${vorschlag.periods} gesendeten Voranmeldungen`;
  const herkunft = `Vorschlag ${formatEuro(vorschlag.betrag)}: ein Elftel von ${formatEuro(vorschlag.vorauszahlungen)} Vorauszahlungen ${year - 1} zuzüglich ${formatEuro(vorschlag.angerechnet)} angerechneter Sondervorauszahlung${hochgerechnet} (aus ${anzahl}).`;
  return vorschlag.fehlend.length === 0 ? herkunft : `${herkunft} Unvollständig, ${nachholen}`;
}

/** Stand für das Jahr; beginnt die Verlängerung im Lauf des Jahres, mit dem ersten Zeitraum (#2788) */
function standText(overview: Overview): string {
  const { year, active, own } = overview;
  if (!active) return "Nicht eingetragen. Voranmeldungen sind am 10. nach Ablauf des Zeitraums fällig.";
  const betrag = own?.sondervorauszahlung ? `, Sondervorauszahlung ${formatEuro(own.sondervorauszahlung)}` : "";
  const spaeter = spaetererBeginn(overview);
  return spaeter
    ? `Besteht ab der Voranmeldung für ${spaeter}${betrag}. Von da an sind Voranmeldungen einen Monat später fällig.`
    : `Besteht für ${year}${betrag}. Voranmeldungen sind einen Monat später fällig.`;
}

/**
 * Wann die Sondervorauszahlung zu zahlen ist: beim ersten Antrag gleichzeitig (§ 48 Abs. 1 Satz 5 UStDV), in den Folgejahren
 * bis zum Termin (Abs. 2). Vor einem Antrag im Lauf des Jahres nennt der Satz davor meist schon den Zeitraum, um dessen Termin
 * es geht; anders, wenn die Verlängerung mit einem Quartal beginnt und die Abgabe danach monatlich wird.
 */
function zahlungText(overview: Overview, termin: NonNullable<Overview["termin"]>): string {
  const ohneVerlaengerung = `, dem Termin der Voranmeldung für ${periodLabel(termin.zeitraum)} ohne die Verlängerung`;
  if (overview.active) return `Melde und zahle sie bis zum ${formatDate(termin.datum)}${ohneVerlaengerung}.`;
  const genannt = spaetererBeginn(overview) !== null && overview.beginn?.month === termin.zeitraum.month;
  return `Melde sie mit dem Antrag an und zahle sie gleichzeitig; fällig ist sie spätestens am ${formatDate(termin.datum)}${genannt ? "" : ohneVerlaengerung}.`;
}

/** Solange ein Antrag noch gilt: ab wann, wenn nicht das ganze Jahr, dann was die Verlängerung kostet und bis wann */
function Erklaerung({ overview }: { overview: Overview }) {
  const { active, termin, unklar } = overview;
  const spaeter = spaetererBeginn(overview);
  return (
    <>
      {!active && spaeter && (
        <p className="small" style={{ margin: 0 }}>
          Beantragst du die Verlängerung heute, gilt sie ab der Voranmeldung für {spaeter}; für die Zeiträume davor ist der Termin vorbei (§ 48 Abs. 1 UStDV).
          {!unklar && " Hast du sie schon länger, trag sie zuerst unter „Außerhalb von Haben“ ein."}
        </p>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        {termin
          ? `Einen Monat mehr Zeit, dafür zahlst du einmal im Jahr vorab ein Elftel der Vorauszahlungen des Vorjahres: die Sondervorauszahlung (§ 47, 48 UStDV). ${zahlungText(overview, termin)} In der letzten Voranmeldung des Jahres wird sie abgezogen (Kz 39).`
          : "Bei vierteljährlicher Abgabe beantragst du die Verlängerung einmal, ohne Sondervorauszahlung; sie gilt, bis du sie zurücknimmst oder das Finanzamt sie widerruft."}
      </p>
    </>
  );
}

/** Kz 38 für den Antrag, mit dem Vorschlag aus dem Vorjahr */
function Antragsbetrag({ overview: { year, vorschlag, sent }, formular }: { overview: Overview; formular: DauerfristFormular }) {
  const { busy, amount, setAmount, berichtigt, setBerichtigt } = formular;
  const fehler = betragFehler(amount);
  const hinweis = vorschlag
    ? vorschlagHinweis(vorschlag, year)
    : "Ohne Vorjahr: ein Elftel der zu erwartenden Vorauszahlungen dieses Jahres (§ 47 Abs. 3 UStDV).";
  return (
    <fieldset className="stack fieldset-plain" disabled={busy}>
      <Field label={BETRAG_NAME} error={fehler ?? undefined} hint={fehler ? undefined : hinweis}>
        {(control) => <input {...control} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
      </Field>
      {sent && (
        <label className="checkbox">
          <input type="checkbox" checked={berichtigt} onChange={(e) => setBerichtigt(e.target.checked)} />
          Berichtigte Anmeldung (Kz 10)
        </label>
      )}
    </fieldset>
  );
}

/** Antrag über ELSTER (USt 1 H), bei monatlicher Abgabe zugleich die Anmeldung der Sondervorauszahlung */
function Antrag({ overview, setup, formular }: { overview: Overview; setup: ElsterSetup & { companyIssues: string[] }; formular: DauerfristFormular }) {
  const { year, active, termin, unklar } = overview;
  const { antrag, manual, betrag } = formular;
  const spaeter = spaetererBeginn(overview);
  const zahlung =
    termin &&
    ` und meldet die Sondervorauszahlung an. ${active ? "Zahle sie bis zum" : "Zahle sie gleichzeitig; fällig ist sie spätestens am"} ${formatDate(termin.datum)}`;
  return (
    <ElsterSubmit
      setup={setup}
      className="stack"
      title={termin ? "Sondervorauszahlung an ELSTER" : "Antrag an ELSTER"}
      ready={setup.companyIssues.length === 0 && !manual.busy && (!termin || betrag !== null)}
      busy={antrag.busy}
      notice={antrag.notice}
      lockedHint={unklar ? ERST_KLAEREN : undefined}
      bestaetigung={{
        titel: termin ? "Sondervorauszahlung verbindlich senden?" : "Antrag auf Dauerfristverlängerung verbindlich senden?",
        text: `Der Antrag geht an das Finanzamt${zahlung ?? ""}.`,
        fakten: [
          { label: "Meldung", value: termin ? "Sondervorauszahlung" : "Antrag auf Dauerfristverlängerung" },
          { label: "Zeitraum", value: String(year) },
          ...(!active && spaeter ? [{ label: "Gilt ab", value: `Voranmeldung für ${spaeter}` }] : []),
          ...(termin && betrag !== null ? [{ label: "Betrag", value: formatEuro(betrag), strong: true }] : []),
        ],
      }}
      footer="Antrag auf Dauerfristverlängerung (USt 1 H) über ERiC. Das Übertragungsprotokoll wird als PDF abgelegt."
      onSubmit={formular.senden}
    />
  );
}

/**
 * Dauerfristverlängerung eines Jahres (§ 46–48 UStDV): Stand, Antrag über ELSTER (USt 1 H) und bei monatlicher Abgabe die
 * Sondervorauszahlung mit dem Vorschlag aus den Vorauszahlungen des Vorjahres; dazu der Eintrag von Hand, wenn der Antrag
 * außerhalb von Haben gestellt wurde oder die Verlängerung endet. Monatlich ist ein Jahr, sobald einer seiner Zeiträume
 * ab der Gründung monatlich ist (`dauerfristFrequency`, #2648); genau dann gibt es einen Termin für die
 * Sondervorauszahlung, und so prüft auch der Antrag. Ein Antrag im Lauf des Jahres gilt erst ab `beginn`; ohne ihn ist es
 * zu spät, und es bleibt der Eintrag von Hand (#2788).
 */
export function DauerfristCard({ overview, setup }: { overview: Overview; setup: ElsterSetup & { companyIssues: string[] } }) {
  const formular = useDauerfristFormular(overview);
  const { year, frequency, beginn, unklar } = overview;
  if (frequency === "keine") {
    return (
      <section className="card" aria-labelledby="dauerfrist-heading">
        <h2 id="dauerfrist-heading" tabIndex={-1}>
          Dauerfristverlängerung {year}
        </h2>
        <p className="small muted" style={{ margin: 0 }}>
          Für {year} ist keine Voranmeldung eingestellt; eine Dauerfristverlängerung braucht es dann nicht.
        </p>
      </section>
    );
  }
  return (
    <section className="card" aria-labelledby="dauerfrist-heading">
      <h2 id="dauerfrist-heading" tabIndex={-1}>
        Dauerfristverlängerung {year}
      </h2>
      <p className="small" style={{ margin: 0 }}>
        {standText(overview)}
      </p>
      <UebermittlungKlaeren unklar={unklar} />
      {beginn ? (
        <>
          <Erklaerung overview={overview} />
          {formular.antragMitBetrag && <Antragsbetrag overview={overview} formular={formular} />}
          <Antrag overview={overview} setup={setup} formular={formular} />
        </>
      ) : (
        <p className="small" style={{ margin: 0 }}>
          Für {year} kannst du die Verlängerung nicht mehr beantragen: Auch der Termin der letzten Voranmeldung des Jahres ist vorbei (§ 48 Abs. 1 UStDV).
          {!unklar && " Hattest du sie schon, trag sie unter „Außerhalb von Haben“ ein."}
        </p>
      )}
      {!unklar && <DauerfristVonHand overview={overview} formular={formular} />}
      <Verlauf overview={overview} />
    </section>
  );
}

function Verlauf({ overview: { year, submissions } }: { overview: Overview }) {
  if (submissions.length === 0) return null;
  return (
    <HistoryList
      label={`Verlauf Dauerfristverlängerung ${year}`}
      entries={submissions.map((entry) => ({
        id: entry.id,
        title: `${ELSTER_KIND_LABEL[entry.kind]}${entry.berichtigt ? " (Berichtigung)" : ""}`,
        facts: [entry.kz38 !== null && `Kz 38 ${formatEuro(entry.kz38)}`, outcomeTicket(entry)],
        error: outcomeError(entry),
        protocolHref: entry.hasPdf ? `/api/protokoll/${entry.id}` : undefined,
        status: outcomeStatus(entry.ok, entry.createdAt),
      }))}
    />
  );
}
