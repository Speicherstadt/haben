import { formatEuro } from "@haben/core";
import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAction } from "../lib/use-action.ts";
import { useBereichAktiv } from "../lib/use-bereich.ts";
import { freeCost, rechargeAmount, rechargeInvoiceName, rechargeStand, rechargeTitle } from "../lib/weiterberechnung.ts";
import type { getDocumentDetail } from "../server/functions/documents.ts";
import { removeRecharge } from "../server/functions/weiterberechnung.ts";
import { BelegWeiterberechnenFormular } from "./BelegWeiterberechnenFormular.tsx";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { Status } from "./Status.tsx";
import { WeiterberechnungenAbrechnen } from "./WeiterberechnungenAbrechnen.tsx";

type Detail = Awaited<ReturnType<typeof getDocumentDetail>>;
type Weiterberechnung = NonNullable<Detail["weiterberechnung"]>;
type Zeile = Weiterberechnung["recharges"][number];

/** Klick auf „An Kunden weiterberechnen“ im Menü `⋯` des Belegs: Die Karte öffnet dann ihr Formular. Gilt nur für diesen Beleg */
export function useWeiterberechnen(belegId: string) {
  const [stand, setStand] = useState({ belegId, klick: 0 });
  const schreiben = useBereichAktiv("rechnungserstellung");
  // Weitergeblättert: Zurück an diesem Beleg soll das Formular nicht von selbst wieder offen stehen
  if (stand.belegId !== belegId) setStand({ belegId, klick: 0 });
  return {
    /** 0 = nicht angefordert; jeder weitere Klick setzt das Formular neu auf */
    klick: stand.belegId === belegId ? stand.klick : 0,
    /** null, wenn „Rechnungen schreiben“ ausgeschaltet ist: Dann gäbe es nichts abzurechnen */
    oeffnen: schreiben ? () => setStand(({ klick }) => ({ belegId, klick: klick + 1 })) : null,
  };
}

/**
 * Weiterberechnung am gebuchten Beleg (#1519): Teile seines Aufwands an Kunden, offen oder schon abgerechnet. Ohne eine
 * steht die Karte nicht da; „An Kunden weiterberechnen“ im Menü `⋯` öffnet sie samt Formular (`klick`). An der Buchung des
 * Belegs ändert sie nichts.
 */
export function BelegWeiterberechnung({ data, inhaber, klick }: { data: Detail; inhaber: boolean; klick: number }) {
  const { document: doc, positionen, weiterberechnung } = data;
  if (!weiterberechnung) return null;
  if (klick === 0 && weiterberechnung.recharges.length === 0 && weiterberechnung.fromReplaced.length === 0) return null;
  return (
    <WeiterberechnungKarte
      key={`${doc.id}-${klick}`}
      documentId={doc.id}
      daten={weiterberechnung}
      inhaber={inhaber}
      angefordert={klick > 0}
      vorschlag={positionen.length === 1 ? (positionen[0]?.description ?? "") : ""}
    />
  );
}

function WeiterberechnungKarte({
  documentId,
  daten,
  inhaber,
  angefordert,
  vorschlag,
}: {
  documentId: string;
  daten: Weiterberechnung;
  inhaber: boolean;
  /** Gleich mit dem Formular für eine neue Weiterberechnung */
  angefordert: boolean;
  /** Bezeichnung für das leere Formular: die Beschreibung der einzigen Position des Belegs */
  vorschlag: string;
}) {
  const router = useRouter();
  const { notice, setNotice, busy, run } = useAction();
  const entfernen = useServerFn(removeRecharge);
  const schreiben = useBereichAktiv("rechnungserstellung");
  const { cost, recharges, fromReplaced } = daten;
  const frei = cost === null ? 0 : freeCost(cost, recharges);
  // Höchstens ein Formular ist offen: das für eine neue Zeile oder das zum Ändern einer (deren id)
  const [offen, setOffen] = useState<string | null>(angefordert && frei > 0 ? "neu" : null);
  const [loeschen, setLoeschen] = useState<Zeile | null>(null);
  const [abrechnen, setAbrechnen] = useState<Zeile | null>(null);
  const hinzufuegen = useRef<HTMLButtonElement>(null);

  const oeffnen = (formular: string) => {
    setNotice(null);
    setOffen(formular);
  };
  const formular = (zeile: Zeile | null) => (
    <BelegWeiterberechnenFormular
      documentId={documentId}
      zeile={zeile}
      frei={frei + (zeile?.costCents ?? 0)}
      vorschlag={vorschlag}
      fertig={async () => {
        await router.invalidate({ sync: true });
        setOffen(null);
        setNotice({ tone: "ok", text: zeile ? "Weiterberechnung gespeichert." : "Weiterberechnung angelegt.", fokus: true });
      }}
      abbrechen={() => {
        flushSync(() => setOffen(null));
        const ziel = zeile ? document.getElementById(`aendern-${zeile.id}`) : hinzufuegen.current;
        ziel?.focus();
      }}
    />
  );
  return (
    <section className="card stack" aria-labelledby="weiterberechnung-titel">
      <div className="stack" style={{ gap: 4 }}>
        <h2 id="weiterberechnung-titel">Weiterberechnung an Kunden</h2>
        <p className="small muted" style={{ margin: 0 }}>
          {cost === null ? "Der Beleg ist storniert: Offenes entfällt, Abgerechnetes bleibt auf der Rechnung." : `${rechargeStand(cost, recharges)}.`}
        </p>
      </div>
      {fromReplaced.length > 0 && (
        <p className="banner banner-info" role="status">
          Aus einem stornierten Beleg, den dieser ersetzt, steht schon auf einer Rechnung:{" "}
          {fromReplaced.map((r) => `${rechargeTitle(r)} an ${r.contactName} (${rechargeInvoiceName(r)})`).join(", ")}. Leg es hier nicht noch einmal an.
        </p>
      )}
      {recharges.length > 0 && (
        <div>
          {recharges.map((zeile) =>
            offen === zeile.id ? (
              <div key={zeile.id} className="history-row" style={{ display: "block", paddingBlock: 12 }}>
                {formular(zeile)}
              </div>
            ) : (
              <WeiterberechnungZeile
                key={zeile.id}
                zeile={zeile}
                entfallen={cost === null}
                inhaber={inhaber}
                schreiben={schreiben}
                gesperrt={busy}
                aendern={() => oeffnen(zeile.id)}
                loeschen={() => setLoeschen(zeile)}
                abrechnen={() => setAbrechnen(zeile)}
              />
            ),
          )}
        </div>
      )}
      <NoticeBanner notice={notice} />
      {inhaber && offen === "neu" && formular(null)}
      {inhaber && schreiben && offen !== "neu" && frei > 0 && (
        <div className="actions">
          <button ref={hinzufuegen} type="button" className="btn" onClick={() => oeffnen("neu")}>
            {recharges.length === 0 ? "An Kunden weiterberechnen" : "Weiteren Teil weiterberechnen"}
          </button>
        </div>
      )}
      <ConfirmDialog
        open={loeschen !== null}
        title="Weiterberechnung entfernen?"
        confirmLabel="Entfernen"
        danger
        onConfirm={() => {
          if (!loeschen) return;
          void run(async () => {
            await entfernen({ data: { id: loeschen.id } });
            await router.invalidate({ sync: true });
          }).then((ok) => ok && setNotice({ tone: "ok", text: "Weiterberechnung entfernt.", fokus: true }));
        }}
        onClose={() => setLoeschen(null)}
      >
        <p>{loeschen && `${rechargeTitle(loeschen)} an ${loeschen.contactName}`}. Der Kostenanteil ist danach wieder frei; der Beleg bleibt gebucht.</p>
      </ConfirmDialog>
      {abrechnen && <WeiterberechnungenAbrechnen contact={{ id: abrechnen.contactId, name: abrechnen.contactName }} onClose={() => setAbrechnen(null)} />}
    </section>
  );
}

/** Eine Weiterberechnung: Kunde und Posten, darunter Kostenanteil und Verkaufspreis, rechts Stand und Knöpfe, solange sie offen ist */
function WeiterberechnungZeile({
  zeile,
  entfallen,
  inhaber,
  schreiben,
  gesperrt,
  aendern,
  loeschen,
  abrechnen,
}: {
  zeile: Zeile;
  /** Beleg storniert: Offenes lässt sich nicht mehr abrechnen */
  entfallen: boolean;
  inhaber: boolean;
  /** „Rechnungen schreiben“ ist eingeschaltet, nur dann lässt sich abrechnen */
  schreiben: boolean;
  gesperrt: boolean;
  aendern: () => void;
  loeschen: () => void;
  abrechnen: () => void;
}) {
  const offen = zeile.invoiceId === null;
  const name = `${rechargeTitle(zeile)} an ${zeile.contactName}`;
  return (
    <div className="history-row">
      <div style={{ minWidth: 0, flex: "1 1 340px", overflowWrap: "anywhere" }}>
        <div>
          <strong>{zeile.contactName}</strong> · {rechargeTitle(zeile)}
        </div>
        <div className="small muted">
          Kostenanteil <span className="amount">{formatEuro(zeile.costCents)}</span> · Verkaufspreis{" "}
          <span className="amount">{formatEuro(rechargeAmount(zeile))}</span> netto
        </div>
      </div>
      <RechnungsStand zeile={zeile} entfallen={entfallen} inhaber={inhaber} />
      {inhaber && offen && (
        <div className="actions">
          {!entfallen && schreiben && (
            <button type="button" className="btn btn-sm" disabled={gesperrt} onClick={abrechnen} aria-label={`${name} abrechnen`}>
              Abrechnen
            </button>
          )}
          {!entfallen && (
            <button type="button" id={`aendern-${zeile.id}`} className="btn btn-sm" disabled={gesperrt} onClick={aendern} aria-label={`${name} ändern`}>
              Ändern
            </button>
          )}
          <button type="button" className="btn btn-sm btn-danger" disabled={gesperrt} onClick={loeschen} aria-label={`${name} entfernen`}>
            Entfernen
          </button>
        </div>
      )}
    </div>
  );
}

/** Offen, entfallen oder die Rechnung, auf der sie steht. Einen Entwurf sieht die Steuerberatung nicht, deshalb dort ohne Link */
function RechnungsStand({ zeile, entfallen, inhaber }: { zeile: Zeile; entfallen: boolean; inhaber: boolean }) {
  if (!zeile.invoiceId) return entfallen ? <Status>Entfallen</Status> : <Status tone="info">Offen</Status>;
  const entwurf = zeile.invoiceStatus === "draft";
  const wort = rechargeInvoiceName(zeile);
  return (
    <Status tone={entwurf ? "neutral" : "ok"} draft={entwurf}>
      {entwurf && !inhaber ? (
        wort
      ) : (
        <Link to="/rechnungen/$id" params={{ id: zeile.invoiceId }}>
          {wort}
        </Link>
      )}
    </Status>
  );
}
