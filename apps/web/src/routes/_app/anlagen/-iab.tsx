import { currentYear, formatEuro } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useId, useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { Erklaerung } from "../../../components/Erklaerung.tsx";
import { EinklappAbschnitt } from "../../../components/firma/EinklappAbschnitt.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { Status } from "../../../components/Status.tsx";
import { useAction } from "../../../lib/use-action.ts";
import { assignIabFn, correctIabFn, type getIabFn, saveIabFn, undoIabFn } from "../../../server/functions/assets.ts";
import { type IabErfassung, IabErfassungsformular } from "./-iab-erfassen.tsx";
import { IabZuordnungsformular } from "./-iab-zuordnen.tsx";

type IabDaten = Awaited<ReturnType<typeof getIabFn>>;
export type Position = IabDaten["bestand"][number];
type Zuordnung = IabDaten["zuordnungen"][number];
export type Anlage = { id: string; name: string; acquisitionDate: string; openingDate: string | null; bookedYears: number[] };

const fristAbgelaufen = (row: Position) => row.jahr + 3 < currentYear();

export function IabAnlagen({ daten, anlagen, jahr, kapitalgesellschaft }: { daten: IabDaten; anlagen: Anlage[]; jahr: number; kapitalgesellschaft: boolean }) {
  const router = useRouter();
  const speichern = useServerFn(saveIabFn);
  const zuordnen = useServerFn(assignIabFn);
  const { busy, notice, run } = useAction();
  const ids = useId();
  const [entwurf, setEntwurf] = useState<Position | null>(null);
  const [erfassenOffen, setErfassenOffen] = useState(false);
  const [zuordnenOffen, setZuordnenOffen] = useState(false);
  const verfuegbar = daten.bestand.filter((row) => row.geprueft && row.offen > 0);

  function aendern(aktion: () => Promise<unknown>, meldung: string, fertig?: () => void) {
    void run(async () => {
      await aktion();
      fertig?.();
      await router.invalidate();
    }, meldung);
  }

  return (
    <section className="card stack" aria-labelledby={`${ids}-titel`}>
      <div className="titel-mit-erklaerung">
        <h2 id={`${ids}-titel`}>Investitionsabzugsbeträge</h2>
        <Erklaerung name="Was ist ein Investitionsabzugsbetrag?">
          Für eine geplante Anschaffung ziehst du bis zu 50 % der Kosten schon in den Jahren davor vom Gewinn ab (Investitionsabzugsbetrag, IAB, § 7g EStG).
          Wird angeschafft, ordnest du den Betrag der Anlage zu; sonst nimmst du ihn im Abzugsjahr zurück.
        </Erklaerung>
      </div>
      <NoticeBanner notice={notice} />
      <IabAbzuege
        bestand={daten.bestand}
        busy={busy}
        ergaenzen={(row) => {
          setEntwurf(row);
          setErfassenOffen(true);
        }}
        aendern={aendern}
      />
      <IabZuordnungen zuordnungen={daten.zuordnungen} busy={busy} aendern={aendern} />
      <EinklappAbschnitt
        id={`${ids}-erfassen`}
        titel={entwurf ? `IAB ${entwurf.jahr} ergänzen` : "IAB erfassen"}
        offen={erfassenOffen}
        onOffen={(offen) => {
          setErfassenOffen(offen);
          if (!offen) setEntwurf(null);
        }}
      >
        <IabErfassungsformular
          key={entwurf?.id ?? String(jahr)}
          entwurf={entwurf}
          jahr={jahr}
          busy={busy}
          speichern={(eingabe: IabErfassung, fertig) =>
            aendern(
              () => speichern({ data: { eingabe, entwurfId: entwurf?.id } }),
              "IAB gespeichert.",
              () => {
                setEntwurf(null);
                fertig();
              },
            )
          }
          abbrechen={() => {
            setEntwurf(null);
            setErfassenOffen(false);
          }}
        />
      </EinklappAbschnitt>
      {verfuegbar.length > 0 && (
        <EinklappAbschnitt id={`${ids}-zuordnen`} titel="IAB einer Anlage zuordnen" offen={zuordnenOffen} onOffen={setZuordnenOffen}>
          <IabZuordnungsformular
            verfuegbar={verfuegbar}
            anlagen={anlagen}
            kapitalgesellschaft={kapitalgesellschaft}
            busy={busy}
            speichern={(eingabe, fertig) => aendern(() => zuordnen({ data: eingabe }), "IAB zugeordnet.", fertig)}
          />
        </EinklappAbschnitt>
      )}
    </section>
  );
}

type Aendern = (aktion: () => Promise<unknown>, meldung: string, fertig?: () => void) => void;

/** Je Abzug eine Zeile: links Jahr und Betrag, rechts der Stand als Status und danach der Knopf, der ihn löst */
function IabAbzuege({ bestand, busy, ergaenzen, aendern }: { bestand: Position[]; busy: boolean; ergaenzen: (row: Position) => void; aendern: Aendern }) {
  const korrigieren = useServerFn(correctIabFn);
  const [rest, setRest] = useState<Position | null>(null);
  if (bestand.length === 0) {
    return (
      <p className="muted" style={{ margin: 0 }}>
        Noch keine Investitionsabzugsbeträge. Neue erfasst du unter „IAB erfassen“.
      </p>
    );
  }
  return (
    <>
      <ul className="iab-liste" aria-label="Abzüge">
        {bestand.map((row) => (
          <li key={row.id} className="history-row">
            <div>
              <div>
                Abzug {row.jahr} · <span className="amount">{formatEuro(row.betrag)}</span>
              </div>
              {(row.art === "altbestand" || row.korrektur > 0) && (
                <div className="small muted">
                  {[row.art === "altbestand" && "übernommener Altbestand", row.korrektur > 0 && `zurückgenommen ${formatEuro(row.korrektur)}`]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              )}
            </div>
            <div className="actions" style={{ alignItems: "center" }}>
              <IabStatus row={row} />
              {!row.geprueft && (
                <button type="button" className="btn btn-sm" onClick={() => ergaenzen(row)} aria-label={`Angaben ergänzen, Abzug ${row.jahr}`}>
                  Angaben ergänzen
                </button>
              )}
              {row.geprueft && row.offen > 0 && (
                <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setRest(row)} aria-label={`Rest zurücknehmen, Abzug ${row.jahr}`}>
                  Rest zurücknehmen
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={rest !== null}
        title={`IAB ${rest?.jahr ?? ""} zurücknehmen?`}
        confirmLabel="Rest zurücknehmen"
        danger
        facts={
          rest
            ? [
                { label: "Abzugsjahr", value: String(rest.jahr) },
                { label: "Zurückgenommen", value: formatEuro(rest.offen), strong: true },
              ]
            : undefined
        }
        onConfirm={() => {
          if (rest) aendern(() => korrigieren({ data: rest.id }), `IAB-Rest für ${rest.jahr} korrigiert.`);
        }}
        onClose={() => setRest(null)}
      >
        <p>
          Der offene Rest erhöht den Gewinn im Abzugsjahr {rest?.jahr}. Ist dessen Erklärung schon abgegeben, musst du sie berichtigen. Einer Anlage lässt sich
          der Rest danach nicht mehr zuordnen.
        </p>
      </ConfirmDialog>
    </>
  );
}

function IabStatus({ row }: { row: Position }) {
  if (!row.geprueft) {
    return (
      <Status tone="warn" emphasis="notice" inline detail="Angaben fehlen">
        Zu prüfen
      </Status>
    );
  }
  if (row.offen <= 0) {
    return (
      <Status tone="ok" inline>
        Erledigt
      </Status>
    );
  }
  if (fristAbgelaufen(row)) {
    return (
      <Status tone="warn" emphasis="urgent" inline detail={`${formatEuro(row.offen)} offen`}>
        Frist abgelaufen
      </Status>
    );
  }
  return (
    <Status inline detail={`${formatEuro(row.offen)} · bis ${row.jahr + 3}`}>
      Offen
    </Status>
  );
}

/** Zugeordnete Anlagen; Zurücknehmen löscht die Zuordnung und bucht eine Korrektur, deshalb erst nach Rückfrage */
function IabZuordnungen({ zuordnungen, busy, aendern }: { zuordnungen: Zuordnung[]; busy: boolean; aendern: Aendern }) {
  const ids = useId();
  const zuruecknehmen = useServerFn(undoIabFn);
  const [gewaehlt, setGewaehlt] = useState<Zuordnung | null>(null);
  if (zuordnungen.length === 0) return null;
  return (
    <div>
      <h3 id={`${ids}-titel`} style={{ margin: 0, fontSize: 14 }}>
        Zugeordnete Anlagen
      </h3>
      <ul className="iab-liste" aria-labelledby={`${ids}-titel`}>
        {zuordnungen.map((row) => (
          <li className="history-row" key={`${row.assetId}-${row.iabId}`}>
            <div>
              <div>{row.name}</div>
              <div className="small muted">
                Hinzurechnung <span className="amount">{formatEuro(row.hinzurechnung)}</span> · Herabsetzung{" "}
                <span className="amount">{formatEuro(row.herabsetzung)}</span>
              </div>
            </div>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setGewaehlt(row)} aria-label={`Zuordnung zurücknehmen, ${row.name}`}>
              Zuordnung zurücknehmen
            </button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={gewaehlt !== null}
        title={`Zuordnung von ${gewaehlt?.name ?? ""} zurücknehmen?`}
        confirmLabel="Zuordnung zurücknehmen"
        danger
        facts={
          gewaehlt
            ? [
                { label: "Hinzurechnung", value: formatEuro(gewaehlt.hinzurechnung) },
                { label: "Herabsetzung", value: formatEuro(gewaehlt.herabsetzung) },
              ]
            : undefined
        }
        onConfirm={() => {
          if (gewaehlt) aendern(() => zuruecknehmen({ data: { assetId: gewaehlt.assetId, iabId: gewaehlt.iabId } }), "Zuordnung zurückgenommen.");
        }}
        onClose={() => setGewaehlt(null)}
      >
        <p>Der Betrag ist danach wieder offen. Eine Herabsetzung fällt weg; bereits gebuchte AfA berichtigt Haben mit einer Korrekturbuchung.</p>
      </ConfirmDialog>
    </div>
  );
}
