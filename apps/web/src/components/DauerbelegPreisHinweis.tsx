import { formatEuro } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { formatDate } from "../lib/format.ts";
import type { DauerbelegPreis } from "../server/modules/bank/index.ts";

/**
 * Anders abgebucht als im Dauerbeleg (#4053): nennt beide Beträge und führt zum angelegten Beleg oder mit dem neuen Betrag
 * zum Dauerbeleg. Beides öffnet nur die Seite, geändert und gebucht wird dort. Kommen mehrere Dauerbelege in Frage, stehen
 * alle da; Haben wählt keinen aus.
 */
export function DauerbelegPreisHinweis({ preise }: { preise: readonly DauerbelegPreis[] }) {
  if (preise.length === 0) return null;
  return (
    <section aria-label="Anderer Betrag als im Dauerbeleg" className="banner banner-info" style={{ display: "grid", gap: 12 }}>
      {preise.length > 1 && <div>Mehrere Dauerbelege dieses Lieferanten kommen in Frage. Prüfe, welcher gemeint ist.</div>}
      {preise.map((p) => (
        <div key={p.belegId} className="stack" style={{ gap: 8, overflowWrap: "anywhere" }}>
          <div>
            <strong>
              Dauerbeleg {p.name}: {formatEuro(p.neu)} statt {formatEuro(p.bisher)}
            </strong>
            <div className="small">
              Beleg vom {formatDate(p.termin)}, noch nicht gebucht.
              {p.dauerbelegAngepasst && " Der Dauerbeleg trägt den neuen Betrag schon, dieser Beleg noch nicht."}
            </div>
          </div>
          <div className="actions">
            <Link to="/belege/$id" params={{ id: p.belegId }} className="btn">
              Beleg prüfen
            </Link>
            {p.uebernehmbar && (
              <Link to="/dauerbelege/$id" params={{ id: p.dauerbelegId }} search={{ betrag: p.neu }} className="btn">
                Ab jetzt {formatEuro(p.neu)}
              </Link>
            )}
          </div>
        </div>
      ))}
      <div className="small">Zum neuen Preis gehört in der Regel eine neue Rechnung.</div>
    </section>
  );
}
