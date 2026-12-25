import { formatEuro } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { type Erinnerung, erinnerungenText, summeText } from "../lib/erinnerungen.ts";
import { formatDate } from "../lib/format.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";

/* Bausteine der Seite „Zahlungserinnerungen freigeben“ (#4064) */

/** Der Hinweis, warum sich nichts senden lässt; die gesperrten Knöpfe zeigen darauf */
export const OHNE_ZUGANG_ID = "erinnerungen-ohne-zugang";

/** Die vorbereiteten Erinnerungen mit Empfänger und offenem Betrag */
export function ErinnerungenTabelle({
  erinnerungen,
  gewaehlt,
  onAlle,
  onUmschalten,
}: {
  erinnerungen: readonly Erinnerung[];
  gewaehlt: ReadonlySet<string>;
  onAlle: () => void;
  onUmschalten: (id: string) => void;
}) {
  return (
    <div className="table freigabe-tabelle">
      <div className="table-row head erinnerung-zeile">
        <input
          type="checkbox"
          className="row-check"
          aria-label="Alle auswählen"
          checked={gewaehlt.size === erinnerungen.length}
          ref={(el) => {
            if (el) el.indeterminate = gewaehlt.size > 0 && gewaehlt.size < erinnerungen.length;
          }}
          onChange={onAlle}
        />
        <div>Rechnung</div>
        <div>Empfänger</div>
        <div>Fällig</div>
        <div className="num">Offen</div>
      </div>
      {erinnerungen.map((e) => (
        <div key={e.id} className="table-row erinnerung-zeile">
          <input
            type="checkbox"
            className="row-check"
            aria-label={`${e.customer}, ${e.number} auswählen`}
            checked={gewaehlt.has(e.id)}
            onChange={() => onUmschalten(e.id)}
          />
          <div>
            <Link to="/rechnungen/$id" params={{ id: e.id }}>
              {e.customer}
            </Link>
            <span className="small muted mono" style={{ display: "block" }}>
              {e.number}
            </span>
          </div>
          <div className="small">{e.empfaenger}</div>
          <div className="small">
            <span className="erinnerung-faellig">fällig </span>
            {formatDate(e.dueDate)}
          </div>
          <div className="num">{formatEuro(e.open)}</div>
        </div>
      ))}
    </div>
  );
}

const fristText = (tage: number | undefined) => (tage === undefined ? "" : ` und mit einer Zahlungsfrist von ${tage} ${tage === 1 ? "Tag" : "Tagen"}`);

/** Knopf zum Senden mit Rückfrage; `children` nennt, was an diesen Erinnerungen besonders ist */
export function ErinnerungenSenden({
  erinnerungen,
  frist,
  gesperrt,
  primaer = false,
  onSenden,
  children,
}: {
  erinnerungen: readonly Erinnerung[];
  /** Zahlungsfrist in Tagen aus den Einstellungen; ohne, wenn die schon erstellte Erinnerung mit ihrer Frist hinausgeht */
  frist?: number;
  /** Ohne E-Mail-Zugang */
  gesperrt: boolean;
  primaer?: boolean;
  onSenden: (erinnerungen: readonly Erinnerung[]) => void;
  children?: ReactNode;
}) {
  const [frage, setFrage] = useState(false);
  const text = erinnerungenText(erinnerungen.length);
  return (
    <>
      <div className="actions">
        <button
          type="button"
          className={primaer ? "btn btn-primary" : "btn"}
          disabled={gesperrt || erinnerungen.length === 0}
          aria-describedby={gesperrt ? OHNE_ZUGANG_ID : undefined}
          onClick={() => setFrage(true)}
        >
          {erinnerungen.length === 0 ? "Zahlungserinnerungen senden" : `${text} senden`}
        </button>
        {erinnerungen.length === 0 && <span className="small muted">Keine ausgewählt</span>}
      </div>
      <ConfirmDialog
        open={frage}
        title={`${text} senden?`}
        confirmLabel="Senden"
        facts={[{ label: "Offener Betrag", value: summeText(erinnerungen), strong: true }]}
        onConfirm={() => onSenden(erinnerungen)}
        onClose={() => setFrage(false)}
      >
        {children}
        <p>
          Jede geht als PDF mit der Vorlage der Zahlungserinnerung an die genannte Adresse, ohne Gebühr und Zinsen{fristText(frist)}. Haben prüft jede Rechnung
          unmittelbar davor noch einmal.
        </p>
        <p>Eine gesendete E-Mail lässt sich nicht zurückholen.</p>
      </ConfirmDialog>
    </>
  );
}

/** Im Mahnwesen: der Weg zur Freigabe, als Hinweis, sobald Erinnerungen warten */
export function ErinnerungenHinweis({ anzahl }: { anzahl: number }) {
  if (anzahl === 0) return null;
  return (
    <div className="banner banner-info">
      <span>
        {erinnerungenText(anzahl)} {anzahl === 1 ? "wartet" : "warten"} auf deine Freigabe. <Link to="/rechnungen/mahnwesen/freigeben">Ansehen und senden</Link>
      </span>
    </div>
  );
}
