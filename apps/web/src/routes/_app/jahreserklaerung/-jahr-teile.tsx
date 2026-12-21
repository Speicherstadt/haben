import { formatEuro } from "@haben/core";
import { useState } from "react";
import { Field } from "../../../components/Field.tsx";
import { Select } from "../../../components/Select.tsx";
import { useAfaBuchen } from "../../../components/AfaBuchen.tsx";
import { NewTabLink } from "../../../components/NewTabLink.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { ELSTER_KIND_LABEL, filingState, jahresergebnisFakt } from "../../../lib/elster.ts";
import { formatDate } from "../../../lib/format.ts";
import { ScrollTable } from "../../../components/ScrollTable.tsx";
import { HistoryList, outcomeError, outcomeStatus } from "../../../components/HistoryList.tsx";
import { TaxReturnCard } from "../../../components/jahreserklaerung/TaxReturnCard.tsx";
import { cardIssues, sperrgrund } from "../../../components/jahreserklaerung/TaxReturnIssues.tsx";
import { ErklaerteZeilen } from "../../../components/jahreserklaerung/ErklaerteZeilen.tsx";
import { EuerTabelle } from "../../../components/jahreserklaerung/EuerTabelle.tsx";
import type { Data } from "../../../components/jahreserklaerung/typen.ts";
import { UstTabelle } from "../../../components/jahreserklaerung/UstTabelle.tsx";
import { FORM_LABEL, SubmitPanel } from "./-jahr-senden.tsx";

export function UstSection({ data }: { data: Data }) {
  const { ust } = data;
  return (
    <TaxReturnCard
      id="ust"
      name="Umsatzsteuererklärung"
      title="Umsatzsteuer"
      state={filingState(ust)}
      issues={cardIssues(ust.issues)}
      // Nach einem Vermerk zählt der abgegebene Betrag, rechts steht Habens Rechnung
      result={jahresergebnisFakt("ust", ust.submitted?.amount ?? ust.anzeige.abschluss)}
      figures={
        <>
          <ErklaerteZeilen form="ust" year={data.year} zeilen={ust.erklaert} vermerkt={ust.submitted !== null} />
          <UstTabelle data={data} />
        </>
      }
      submission={<SubmitPanel form="ust" data={data} sperrgrund={sperrgrund(ust.issues)} sent={Boolean(ust.sent)} submitted={ust.submitted} />}
    />
  );
}

/**
 * Der Abruf der Jahresaufstellung (#2934) hängt an der Datenlage, nicht an der Zahl der Anlage EÜR und nicht an der
 * Rechtsform: Belege mit `arbeitszimmer` gibt es auch in der GbR. `vorhanden` entscheidet der Server
 * (`arbeitszimmerAufstellungVorhanden`, dieselbe Entscheidung wie `arbeitszimmerAufstellungJahr`); `figures.arbeitszimmer`
 * taugt dafür nicht, weil es einen Beleg erst mit der Zahlung trägt (§ 11 EStG).
 */
export function ArbeitszimmerAufstellungLink({ year, vorhanden }: { year: number; vorhanden: boolean }) {
  if (!vorhanden) return null;
  return (
    <p className="small">
      <NewTabLink href={`/api/jahreserklaerung/arbeitszimmer/${year}`}>Jahresaufstellung des Arbeitszimmers (PDF)</NewTabLink>{" "}
      <span className="muted">Flächenanteil, Zeiträume und die Jahrespauschale getrennt; das Blatt addiert die beiden Wege nicht.</span>
    </p>
  );
}

export function EuerSection({ data }: { data: Data }) {
  const { betriebe } = data.euer;
  return betriebe ? <EuerJeBetrieb data={data} betriebe={betriebe} /> : <EuerKarte data={data} />;
}

/**
 * Die Anlage EÜR als Karte. Mit eingeschalteten Betrieben zeigt sie einen Betrieb (`betrieb`, `data.euer` und `data.euerRows` tragen dann
 * dessen Werte, EuerJeBetrieb), ohne `betrieb` mit `gesamt` die Summe aller Betriebe ohne Abgabe (#484).
 */
function EuerKarte({
  data,
  betrieb,
  ohneZuordnung = 0,
  gesamt = false,
}: {
  data: Data;
  betrieb?: { id: string; name: string } | undefined;
  /** Gewinnwirkung der Buchungen ohne Zuordnung, die der Rückfall-Betrieb trägt */
  ohneZuordnung?: number;
  gesamt?: boolean;
}) {
  const { euer } = data;
  // Fehlt nur die AfA des Jahres, lässt sie sich hier buchen (#2884); die Anlage EÜR gibt es nie in GmbH und UG, Privatnutzung also immer
  const afa = useAfaBuchen(euer.afaBuchen ?? { jahr: data.year, anlagen: 0, summe: 0, fahrzeuge: [], buchbar: false }, { person: true, zuDenAnlagen: true });
  const afaKnopf = euer.afaBuchen?.buchbar ? (
    <button type="button" className="btn btn-sm" onClick={afa.oeffnen} disabled={afa.busy}>
      {afa.titel}
    </button>
  ) : null;
  return (
    <TaxReturnCard
      id="euer"
      name={betrieb ? `Anlage EÜR ${betrieb.name}` : "Anlage EÜR"}
      title={betrieb ? `Anlage EÜR ${betrieb.name}` : gesamt ? "Anlage EÜR Gesamt" : "Anlage EÜR"}
      state={gesamt ? null : filingState(euer)}
      issues={cardIssues(euer.issues, { "afa-buchen": afaKnopf })}
      result={jahresergebnisFakt("euer", euer.submitted?.amount ?? euer.gewinn)}
      figures={
        <>
          <NoticeBanner notice={afa.notice} />
          {afa.rueckfrage}
          <ErklaerteZeilen form="euer" year={data.year} zeilen={euer.erklaert} vermerkt={euer.submitted !== null} betriebId={betrieb?.id} />
          <EuerTabelle data={data} />
          {ohneZuordnung !== 0 && (
            <p className="small muted">
              Davon ohne Zuordnung: {formatEuro(ohneZuordnung)}. Haben rechnet es diesem Betrieb zu, weil die Buchungen keine Kostenstelle eines Betriebs
              tragen.
            </p>
          )}
          <ArbeitszimmerAufstellungLink year={data.year} vorhanden={data.arbeitszimmerAufstellung} />
          {euer.anlagen.length > 0 && (
            <div className="field-group">
              <div className="section-label">Anlagenverzeichnis (Anlage AVEÜR)</div>
              <ScrollTable className="report-table">
                <thead>
                  <tr>
                    <th>Anlage</th>
                    <th className="num">Gruppe</th>
                    <th className="num">Buchwert Beginn</th>
                    <th className="num">AfA</th>
                    <th className="num">Sonder-AfA</th>
                    <th className="num">Abgang</th>
                    <th className="num">Buchwert Ende</th>
                  </tr>
                </thead>
                <tbody>
                  {euer.anlagen.map((a) => (
                    <tr key={`${a.bezeichnung}-${a.anschaffung}`}>
                      <td>
                        {a.bezeichnung}
                        <div className="small muted">
                          {formatDate(a.anschaffung)} · {formatEuro(a.anschaffungskosten)}
                        </div>
                      </td>
                      <td className="num small muted">
                        {a.gruppe === "kfz" ? "Kfz" : a.gruppe === "buero" ? "Büro" : a.gruppe === "sammelposten" ? "Sammelposten" : "Andere"}
                      </td>
                      <td className="num">{formatEuro(a.buchwertBeginn)}</td>
                      <td className="num">{formatEuro(a.afa)}</td>
                      <td className="num">{formatEuro(a.sonderAfa ?? 0)}</td>
                      <td className="num">{a.abgang ? formatEuro(a.abgang) : "–"}</td>
                      <td className="num">{formatEuro(a.buchwertEnde)}</td>
                    </tr>
                  ))}
                </tbody>
              </ScrollTable>
              <p className="small muted">
                Anlagen, die im Jahr angeschafft wurden, stehen mit den Anschaffungskosten im Buchwert zu Beginn. Geringwertige Wirtschaftsgüter gehören nicht
                ins Verzeichnis.
              </p>
            </div>
          )}
        </>
      }
      submission={
        gesamt ? (
          <p className="small muted">
            Die Anlage EÜR geht je Betrieb raus. Gesamt zeigt die Summe aller Betriebe; übermittelt oder vermerkt wird beim Betrieb.
          </p>
        ) : (
          <SubmitPanel form="euer" data={data} betrieb={betrieb} sperrgrund={sperrgrund(euer.issues)} sent={Boolean(euer.sent)} submitted={euer.submitted} />
        )
      }
    />
  );
}

/** Mit eingeschalteten Betrieben: der Schalter „Anlage EÜR für“ wählt einen Betrieb oder Gesamt, die Karte zeigt dessen Stand */
function EuerJeBetrieb({ data, betriebe }: { data: Data; betriebe: NonNullable<Data["euer"]["betriebe"]> }) {
  const GESAMT = "gesamt";
  // Zuerst der erste Betrieb ohne Abgabe, sonst Gesamt
  const [gewaehlt, setGewaehlt] = useState(() => betriebe.find((b) => !b.sent && !b.submitted)?.betrieb.id ?? GESAMT);
  const eintrag = betriebe.find((b) => b.betrieb.id === gewaehlt);
  const zeilen = data.euerBetriebe?.find((b) => b.id === gewaehlt)?.euerRows;
  return (
    <div className="stack">
      <Field label="Anlage EÜR für">
        {(control) => (
          <Select
            {...control}
            value={gewaehlt}
            onChange={setGewaehlt}
            options={[
              ...betriebe.map((b) => ({
                value: b.betrieb.id,
                label: b.betrieb.name,
                description: filingState(b).done ? "Abgegeben" : "Offen",
              })),
              { value: GESAMT, label: "Gesamt", description: "Summe aller Betriebe, ohne Abgabe" },
            ]}
          />
        )}
      </Field>
      {eintrag && zeilen ? (
        <EuerKarte
          key={eintrag.betrieb.id}
          data={{ ...data, euer: { ...data.euer, ...eintrag }, euerRows: zeilen }}
          betrieb={eintrag.betrieb}
          ohneZuordnung={eintrag.ohneZuordnung}
        />
      ) : (
        <EuerKarte key={GESAMT} data={data} gesamt />
      )}
    </div>
  );
}

export function History({ data }: { data: Data }) {
  // Je Betrieb steht eine eigene Anlage EÜR im Verlauf: der Name sagt, welche
  const betriebName = (id: string | null) => data.euer.betriebe?.find((b) => b.betrieb.id === id)?.betrieb.name;
  return (
    <section className="card jump-target" id="verlauf" aria-labelledby="history-heading">
      <h2 id="history-heading">Verlauf {data.year}</h2>
      {data.history.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          Noch nichts geprüft oder gesendet.
        </p>
      ) : (
        <HistoryList
          entries={data.history.map((entry) => ({
            id: entry.id,
            title: [FORM_LABEL[entry.form], entry.form === "euer" ? betriebName(entry.betriebId) : undefined].filter(Boolean).join(" · "),
            facts: [`${ELSTER_KIND_LABEL[entry.kind]}${entry.correctsId ? " (Berichtigung)" : ""}`, entry.transferTicket && `Ticket ${entry.transferTicket}`],
            error: outcomeError(entry),
            protocolHref: entry.hasPdf ? `/api/protokoll/${entry.id}` : undefined,
            status: outcomeStatus(entry.ok, entry.createdAt),
          }))}
        />
      )}
    </section>
  );
}
