import { bwaZeitraumText, formatKm, formatPercent, imZeitraum, TRIP_KIND_LABEL, type TripLogSummary, type WirtschaftsjahrEinstellung } from "@haben/core";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { FreierZeitraum } from "../../components/FreierZeitraum.tsx";
import { zeitraeume } from "../../components/Ledger.tsx";
import { NoticeBanner } from "../../components/NoticeBanner.tsx";
import { JahrAuswahl, ZeitraumAuswahl, Zeitraumwahl } from "../../components/Zeitraumwahl.tsx";
import { bwaJahr } from "../../lib/bwa-auswahl.ts";
import { fahrtenbuchDateiAdresse, type FahrtenbuchSuche, fahrtenbuchSuche, type FahrtenbuchWahl, fahrtenbuchWahl } from "../../lib/fahrtenbuch.ts";
import { formatDate } from "../../lib/format.ts";
import { artZuCode, codeZuArt, HOECHSTENS_JAHRE, laufendesJahr, naheJahre, zeitraumSchritt } from "../../lib/jahre.ts";
import { menueGruppe } from "../../lib/menue-gruppe.ts";
import { tabTitel } from "../../lib/tab-titel.ts";
import { useAction } from "../../lib/use-action.ts";
import { archiveVehicleFn, getFahrtenbuch } from "../../server/functions/fahrtenbuch.ts";
import styles from "../../styles/auswertungen.css?url";
import { type FahrtEingabe, fahrtAusLuecke, neueFahrt } from "./-fahrtenbuch-eingabe.ts";
import { FahrtDialog } from "./-fahrtenbuch-fahrt.tsx";
import { type Fahrzeug, FahrzeugDialog, FahrzeugKarte } from "./-fahrtenbuch-fahrzeug.tsx";
import { anteilHinweis } from "./-fahrtenbuch-hinweis.ts";
import { FahrtenListe } from "./-fahrtenbuch-liste.tsx";

/*
 * Fahrtenbuch (#1092): Fahrten und Kilometerstände je Fahrzeug, Kilometer je Art und betrieblicher Anteil im gewählten Zeitraum,
 * Export als CSV und PDF. Bucht nichts. Fahrzeug und Zeitraum stehen in der Adresse (lib/fahrtenbuch.ts).
 */

export const Route = createFileRoute("/_app/fahrtenbuch")({
  validateSearch: fahrtenbuchSuche,
  loaderDeps: ({ search }) => search,
  loader: ({ deps, context }) =>
    getFahrtenbuch({ data: { vehicleId: deps.fahrzeug, zeitraum: fahrtenbuchWahl(deps, context.wirtschaftsjahrBeginn).zeitraum } }),
  head: () => ({ meta: [{ title: tabTitel("Fahrtenbuch") }], links: [{ rel: "stylesheet", href: styles }] }),
  component: FahrtenbuchPage,
});

type Neu = (s: Partial<FahrtenbuchSuche>) => void;

function ZeitraumImKopf({
  wahl: { jahr, art, zeitraum },
  wj,
  suche,
  neu,
}: {
  wahl: FahrtenbuchWahl;
  wj: WirtschaftsjahrEinstellung;
  suche: FahrtenbuchSuche;
  neu: Neu;
}) {
  const frei = art === "frei";
  const ziel = (schritt: 1 | -1) => {
    const s = frei ? null : zeitraumSchritt({ jahr, code: artZuCode(art) }, schritt, wj);
    return s && { label: s.label, link: { to: "/fahrtenbuch" as const, search: { ...suche, jahr: s.ziel.jahr, zeitraum: codeZuArt(s.ziel.code) } } };
  };
  return (
    <Zeitraumwahl label="Zeitraum wählen" zurueck={ziel(-1)} vor={ziel(1)}>
      <ZeitraumAuswahl
        label="Zeitraum"
        wert={art}
        optionen={[...zeitraeume(jahr, wj.beginnMonat), { value: "frei", label: "Von–bis" }]}
        onWahl={(wert) => neu({ jahr, zeitraum: wert, von: wert === "frei" ? zeitraum.von : undefined, bis: wert === "frei" ? zeitraum.bis : undefined })}
      />
      <JahrAuswahl jahr={jahr} jahre={naheJahre(jahr, laufendesJahr(wj.beginnMonat))} wj={wj} disabled={frei} onWahl={(j) => neu({ jahr: j, zeitraum: art })} />
    </Zeitraumwahl>
  );
}

function Kennzahl({ label, wert, hinweis }: { label: string; wert: string; hinweis?: string | undefined }) {
  return (
    <div className="card">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{wert}</div>
      {hinweis && <div className="small muted">{hinweis}</div>}
    </div>
  );
}

function Kennzahlen({ summary: { km, unrecorded, business, total, businessShare } }: { summary: TripLogSummary }) {
  return (
    <div className="grid-5">
      <Kennzahl
        label="Betrieblicher Anteil"
        wert={businessShare === null ? "–" : formatPercent(businessShare)}
        hinweis={businessShare === null ? undefined : `${formatKm(business)} von ${formatKm(total)}`}
      />
      <Kennzahl label="Betriebliche Fahrten" wert={formatKm(km.betrieblich)} />
      <Kennzahl label="Wege zur Betriebsstätte" wert={formatKm(km.betriebsstaette)} hinweis="zählen als betrieblich" />
      <Kennzahl label="Privatfahrten" wert={formatKm(km.privat)} />
      <Kennzahl label="Ohne Aufzeichnung" wert={formatKm(unrecorded)} hinweis="zählen als nicht betrieblich" />
    </div>
  );
}

const aufgezeichnet = ({ first, last }: TripLogSummary) =>
  first && last && `Aufgezeichnet vom ${formatDate(first.date)} (${formatKm(first.km)}) bis ${formatDate(last.date)} (${formatKm(last.km)}).`;

function OhneFahrzeug({ onAnlegen }: { onAnlegen: () => void }) {
  return (
    <section className="card" aria-label="Fahrzeuge">
      <p className="muted" style={{ margin: 0 }}>
        Hier stehen die Fahrten je Fahrzeug, egal ob es dir privat gehört oder dem Betrieb. Leg zuerst das Fahrzeug an, dann trägst du den Kilometerstand und
        die Fahrten ein.
      </p>
      <button type="button" className="btn btn-primary" style={{ alignSelf: "flex-start" }} onClick={onAnlegen}>
        Fahrzeug anlegen
      </button>
    </section>
  );
}

/** Offener Dialog: Fahrt mit ihren Vorgaben oder ein Fahrzeug (null: neu) */
type Dialog = { art: "fahrt"; start: FahrtEingabe } | { art: "fahrzeug"; fahrzeug: Fahrzeug | null } | null;

function FahrtenbuchPage() {
  const { vehicles, vehicle, log, references, contacts, today, zeitraum } = Route.useLoaderData();
  const { rechtsform, wirtschaftsjahrBeginn, wirtschaftsjahr } = Route.useRouteContext();
  const suche = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const archive = useServerFn(archiveVehicleFn);
  const { busy, notice, setNotice, run } = useAction();
  const [dialog, setDialog] = useState<Dialog>(null);
  const wahl = fahrtenbuchWahl(suche, wirtschaftsjahrBeginn);
  const neu: Neu = (s) => void navigate({ search: (prev) => ({ ...prev, ...s }) });
  const zeitraumText = bwaZeitraumText(zeitraum);
  const eintragbar = vehicle !== null && !vehicle.archived;

  const fahrzeugAnlegen = () => setDialog({ art: "fahrzeug", fahrzeug: null });

  /** sync: erst die neue Liste, dann schließt der Dialog */
  async function neuLaden(text: string) {
    await router.invalidate({ sync: true });
    setDialog(null);
    setNotice({ tone: "ok", text });
  }

  async function fahrtEingetragen({ kind, startDate }: FahrtEingabe) {
    const text = `${TRIP_KIND_LABEL[kind]} eingetragen.`;
    await neuLaden(imZeitraum(zeitraum, startDate) ? text : `${text} Das Datum liegt außerhalb des gezeigten Zeitraums.`);
  }

  async function fahrzeugGespeichert(fahrzeug: string, text: string) {
    await navigate({ search: (prev) => ({ ...prev, fahrzeug }) });
    await neuLaden(text);
  }

  function archivieren({ id, archived }: Fahrzeug) {
    void run(async () => {
      await archive({ data: { id, archived: !archived } });
      await neuLaden(archived ? "Fahrzeug wiederhergestellt." : "Fahrzeug archiviert. Seine Fahrten bleiben in Auswertung und Export.");
    });
  }

  const hinweis = vehicle && log && anteilHinweis(vehicle.assignment, log.summary, rechtsform);
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">{menueGruppe("/fahrtenbuch")}</div>
          <h1>Fahrtenbuch{vehicle && ` ${zeitraumText}`}</h1>
        </div>
        <div className="actions">
          {vehicle ? (
            <>
              <ZeitraumImKopf wahl={wahl} wj={wirtschaftsjahr} suche={suche} neu={neu} />
              <a className="btn" href={fahrtenbuchDateiAdresse("csv", vehicle.id, wahl)} download>
                CSV
              </a>
              <a className="btn" href={fahrtenbuchDateiAdresse("pdf", vehicle.id, wahl)} download>
                PDF
              </a>
              {eintragbar && (
                <button type="button" className="btn btn-primary" onClick={() => setDialog({ art: "fahrt", start: neueFahrt(vehicle.last, today) })}>
                  Fahrt eintragen
                </button>
              )}
            </>
          ) : (
            <button type="button" className="btn btn-primary" onClick={fahrzeugAnlegen}>
              Fahrzeug anlegen
            </button>
          )}
        </div>
      </div>
      {vehicle && wahl.art === "frei" && (
        <FreierZeitraum
          zeitraum={wahl.zeitraum}
          hoechstensJahre={HOECHSTENS_JAHRE}
          folgtAdresse
          onChange={(z) => neu({ ...z, zeitraum: "frei", jahr: bwaJahr(z.bis, wirtschaftsjahrBeginn) })}
        />
      )}
      <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>
        Das Fahrtenbuch zeigt, wie viel du betrieblich fährst. Trag jede Fahrt gleich ein, mit Kilometerstand zu Beginn und am Ende. Gebucht wird hier nichts.
      </p>
      <NoticeBanner notice={notice} />
      {vehicle && log ? (
        <>
          <FahrzeugKarte
            fahrzeuge={vehicles}
            fahrzeug={vehicle}
            busy={busy}
            onNeu={fahrzeugAnlegen}
            onBearbeiten={() => setDialog({ art: "fahrzeug", fahrzeug: vehicle })}
            onArchivieren={() => archivieren(vehicle)}
          />
          <Kennzahlen summary={log.summary} />
          {hinweis && (
            <div className="banner banner-info" role="note">
              {hinweis}
            </div>
          )}
          <section className="card" aria-labelledby="fahrten-heading">
            <h2 id="fahrten-heading">Einträge {zeitraumText}</h2>
            {aufgezeichnet(log.summary) && (
              <p className="small muted" style={{ margin: 0 }}>
                {aufgezeichnet(log.summary)}
              </p>
            )}
            {log.entries.length === 0 && log.summary.gaps.length === 0 ? (
              <Leer eintragbar={eintragbar} onEintragen={() => setDialog({ art: "fahrt", start: neueFahrt(vehicle.last, today) })} />
            ) : (
              <FahrtenListe
                entries={log.entries}
                gaps={log.summary.gaps}
                busy={busy}
                run={run}
                onStorniert={() => neuLaden("Eintrag storniert.")}
                onLuecke={eintragbar ? (luecke) => setDialog({ art: "fahrt", start: fahrtAusLuecke(luecke, today) }) : null}
              />
            )}
          </section>
        </>
      ) : (
        <OhneFahrzeug onAnlegen={fahrzeugAnlegen} />
      )}
      {dialog?.art === "fahrt" && vehicle && (
        <FahrtDialog start={dialog.start} fahrzeug={vehicle} contacts={contacts} heute={today} onClose={() => setDialog(null)} onDone={fahrtEingetragen} />
      )}
      {dialog?.art === "fahrzeug" && (
        <FahrzeugDialog fahrzeug={dialog.fahrzeug} references={references} onClose={() => setDialog(null)} onDone={fahrzeugGespeichert} />
      )}
    </>
  );
}

function Leer({ eintragbar, onEintragen }: { eintragbar: boolean; onEintragen: () => void }) {
  return (
    <>
      <p className="muted" style={{ margin: 0 }}>
        Keine Einträge in diesem Zeitraum.{eintragbar && " Beginn mit der ersten Fahrt oder mit der Art „Nur Kilometerstand“; ab da zählt jeder Kilometer."}
      </p>
      {eintragbar && (
        <button type="button" className="btn btn-primary" style={{ alignSelf: "flex-start" }} onClick={onEintragen}>
          Fahrt eintragen
        </button>
      )}
    </>
  );
}
