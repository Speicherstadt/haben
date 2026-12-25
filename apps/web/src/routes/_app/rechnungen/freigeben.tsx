import { formatEuro } from "@haben/core";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod/mini";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { Field } from "../../../components/Field.tsx";
import { FestschreibenHinweise } from "../../../components/FestschreibenHinweise.tsx";
import { FreigabeFortschritt, FreigabeGruende, FreigabeSumme, FreigabeTabelle, mailZeilen, offeneZeilen } from "../../../components/FreigabeTeile.tsx";
import { FINALIZE_DIALOG_TEXT } from "../../../components/InvoiceEditorHinweise.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { Select } from "../../../components/Select.tsx";
import { useFreigabe } from "../../../components/use-freigabe.ts";
import { type FreigabeDaten, type LaufDaten, laufName, zusammen } from "../../../lib/freigabe.ts";
import { isoDatum } from "../../../lib/listen-zeitraum.ts";
import { tabTitel } from "../../../lib/tab-titel.ts";
import { getFreigabe } from "../../../server/functions/entwuerfe-freigeben.ts";
import styles from "../../../styles/freigabe.css?url";

export const Route = createFileRoute("/_app/rechnungen/freigeben")({
  validateSearch: z.object({ quelle: z.optional(z.string()), datum: z.optional(isoDatum) }),
  loaderDeps: ({ search: { quelle, datum } }) => ({ quelle, datum }),
  loader: ({ deps }) => getFreigabe({ data: deps }),
  head: () => ({ meta: [{ title: tabTitel("Entwürfe freigeben") }], links: [{ rel: "stylesheet", href: styles }] }),
  component: FreigabePage,
});

const schluessel = ({ quelle, datum }: { quelle: string; datum: string }) => `${datum} ${quelle}`;

function FreigabePage() {
  const { laeufe, lauf, mailBereit } = Route.useLoaderData();
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">
            <Link to="/rechnungen">Rechnungen</Link> › Freigeben
          </div>
          <h1>Entwürfe freigeben</h1>
        </div>
      </div>
      {lauf ? (
        // Je Lauf ein eigener Zustand: Ein Wechsel verwirft Prüfung und Auswahl
        <LaufSeite key={schluessel(lauf)} lauf={lauf} laeufe={laeufe} mailBereit={mailBereit} />
      ) : (
        <section className="card" aria-label="Läufe">
          <p className="muted" style={{ margin: 0 }}>
            Hier prüfst du Rechnungsentwürfe, die ein Fremdsystem über die REST-API angelegt hat, und schreibst sie gemeinsam fest. Zurzeit wartet keiner.
          </p>
        </section>
      )}
    </>
  );
}

function LaufWahl({ lauf, laeufe, busy }: { lauf: LaufDaten; laeufe: FreigabeDaten["laeufe"]; busy: boolean }) {
  const navigate = Route.useNavigate();
  const aktuell = { quelle: lauf.quelle, datum: lauf.datum, entwuerfe: lauf.entwuerfe.length, fehlgeschlagen: 0 };
  // Ein fertiger Lauf steht nicht mehr in der Liste, bleibt aber gewählt, solange die Seite ihn zeigt
  const alle = laeufe.some((l) => schluessel(l) === schluessel(lauf)) ? laeufe : [aktuell, ...laeufe];
  return (
    <Field label="Quelle und Rechnungsdatum">
      {(control) => (
        <Select
          {...control}
          value={schluessel(lauf)}
          disabled={busy}
          options={alle.map((l) => ({ value: schluessel(l), label: laufName(l) }))}
          onChange={(wert) => {
            const ziel = alle.find((l) => schluessel(l) === wert);
            if (ziel) void navigate({ search: { quelle: ziel.quelle, datum: ziel.datum }, resetScroll: false });
          }}
        />
      )}
    </Field>
  );
}

function LaufSeite({ lauf, laeufe, mailBereit }: { lauf: LaufDaten; laeufe: FreigabeDaten["laeufe"]; mailBereit: boolean }) {
  const f = useFreigabe(lauf, mailBereit);
  const busy = f.fortschritt !== null;
  // Solange etwas läuft, steht nur der Fortschritt da, nicht eine Liste, an der sich nichts mehr ändern lässt
  const fertigGeprueft = f.geprueft && !busy;
  const offen = offeneZeilen(f.ergebnis ?? []);
  return (
    <>
      <section className="card" aria-label="Lauf">
        <LaufWahl lauf={lauf} laeufe={laeufe} busy={busy} />
        {lauf.entwuerfe.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            In diesem Lauf ist kein Entwurf mehr offen.
          </p>
        ) : (
          <div className="actions">
            <button type="button" className={f.geprueft ? "btn" : "btn btn-primary"} disabled={busy} onClick={() => void f.onPruefen()}>
              {f.geprueft ? "Noch einmal prüfen" : `${lauf.entwuerfe.length === 1 ? "Entwurf" : `${lauf.entwuerfe.length} Entwürfe`} prüfen`}
            </button>
          </div>
        )}
      </section>
      <NoticeBanner notice={f.notice} />
      {f.fortschritt && <FreigabeFortschritt stand={f.fortschritt} onAnhalten={f.anhalten} />}
      {offen.length > 0 && (
        <section className="card" aria-labelledby="freigabe-offen">
          <h2 id="freigabe-offen">Offen geblieben</h2>
          <FreigabeGruende zeilen={offen} />
        </section>
      )}
      {fertigGeprueft && f.ausgeschlossen.length > 0 && (
        <section className="card" aria-labelledby="freigabe-ausgeschlossen">
          <h2 id="freigabe-ausgeschlossen">Nicht dabei ({f.ausgeschlossen.length})</h2>
          <FreigabeGruende zeilen={f.ausgeschlossen.map((e) => ({ id: e.id, kunde: e.kunde, zeile: e.kennung, grund: e.grund }))} />
        </section>
      )}
      {fertigGeprueft && <Auswahl freigabe={f} lauf={lauf} mailBereit={mailBereit} />}
      {lauf.ohneMail.length > 0 && (
        <section className="card" aria-labelledby="freigabe-ohne-mail">
          <h2 id="freigabe-ohne-mail">Noch nicht per E-Mail gesendet ({lauf.ohneMail.length})</h2>
          <FreigabeGruende zeilen={mailZeilen(lauf.ohneMail)} />
          {mailBereit && (
            <div className="actions">
              <button type="button" className="btn" disabled={busy} onClick={() => void f.onNachholen()}>
                {lauf.ohneMail.length === 1 ? "E-Mail senden" : `${lauf.ohneMail.length} E-Mails senden`}
              </button>
            </div>
          )}
        </section>
      )}
    </>
  );
}

/** Wählbare Entwürfe mit Übersicht, Versand und Rückfrage */
function Auswahl({ freigabe: f, lauf, mailBereit }: { freigabe: ReturnType<typeof useFreigabe>; lauf: LaufDaten; mailBereit: boolean }) {
  const [frage, setFrage] = useState(false);
  const summe = zusammen(f.auswahl);
  const aktion = f.senden ? "festschreiben und senden" : "festschreiben";
  const rechnungen = summe.anzahl === 1 ? "Eine Rechnung" : `${summe.anzahl} Rechnungen`;
  return (
    <section className="card" aria-labelledby="freigabe-auswahl">
      <h2 id="freigabe-auswahl">Bereit zum Festschreiben ({f.waehlbar.length})</h2>
      <label className="checkbox">
        <input type="checkbox" checked={f.senden} disabled={!mailBereit} onChange={(e) => f.setSenden(e.target.checked)} />
        <span>Danach mit der Vorlage per E-Mail an die Kunden senden</span>
      </label>
      {!mailBereit && (
        <p className="small muted" style={{ margin: 0 }}>
          Zum Senden fehlt ein E-Mail-Zugang (Einstellungen › E-Mail-Versand).
        </p>
      )}
      {f.waehlbar.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          Kein Entwurf ist bereit. Die Gründe stehen oben.
        </p>
      ) : (
        <>
          <FreigabeSumme summe={summe} />
          {/* Über der Tabelle: Darunter läge er bei einem Lauf mit hunderten Zeilen weit unten */}
          <div className="actions">
            <button type="button" className="btn btn-primary" disabled={summe.anzahl === 0} onClick={() => setFrage(true)}>
              {rechnungen} {aktion}
            </button>
          </div>
          <FreigabeTabelle entwuerfe={f.waehlbar} gewaehlt={new Set(f.auswahl.map((e) => e.id))} onAlle={f.alle} onUmschalten={f.umschalten} />
        </>
      )}
      <ConfirmDialog
        open={frage}
        title={`${rechnungen} ${aktion}?`}
        confirmLabel={f.senden ? "Festschreiben und senden" : "Festschreiben"}
        facts={[
          { label: "Netto", value: formatEuro(summe.net) },
          { label: "Umsatzsteuer", value: formatEuro(summe.tax) },
          { label: "Zahlungsarten", value: summe.zahlungsarten },
          { label: "Brutto", value: formatEuro(summe.gross), strong: true },
        ]}
        onConfirm={() => void f.onFreigeben()}
        onClose={() => setFrage(false)}
      >
        <FestschreibenHinweise open={frage} earlierThanLast={lauf.spaeter} numberDate={lauf.datum} ustId={null} />
        <p>Für jede Rechnung: {FINALIZE_DIALOG_TEXT} Gebucht wird wie beim einzelnen Festschreiben.</p>
        <p>Danach sind die Rechnungen nicht mehr änderbar; Korrekturen laufen über Storno oder Rechnungskorrektur.</p>
      </ConfirmDialog>
    </section>
  );
}
