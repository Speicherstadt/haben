import { formatEuro } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { Icon } from "../../../components/Icon.tsx";
import { ABLEGEN_GRUND, VORLAGE_HINWEIS } from "../../../lib/belegliste.ts";
import { formatDate } from "../../../lib/format.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

/*
 * Vorlagegrundlagen auf der Belegseite (#3298): „Vorlage: …“ mit Verweis auf den Dauerbeleg, „Abgelegt …“ mit Grund,
 * Datum und „Rückgängig“, und statt der Positionsliste der Abschlag laut Schreiben. Die Positionen bleiben gespeichert
 * (Entscheidung 10, Runde 4), werden aber hier nicht gezeigt und sind nicht buchbar.
 */

/** Freitext aus `abgelegt_grund` lesbar: fester Wert oder „kein_buchungsbeleg: Freitext“ */
export function ablegenGrundText(grund: string | null): string {
  if (!grund) return "kein Buchungsbeleg";
  if (grund === ABLEGEN_GRUND) return "kein Buchungsbeleg";
  if (grund.startsWith(`${ABLEGEN_GRUND}: `)) return grund.slice(ABLEGEN_GRUND.length + 2);
  return grund;
}

/** Hinweise über dem Formular: Kette zur Vorlage oder Ablage mit Rückgängig-Knopf */
export function VorlageHinweise({ data, inhaber, busy, onRueckgaengig }: { data: Detail; inhaber: boolean; busy: boolean; onRueckgaengig: () => void }) {
  const doc = data.document;
  if (data.zustand === "in_vorlage") {
    return (
      <div className="banner banner-info" role="status">
        <Icon name="info" />
        <span>
          Vorlage:{" "}
          {data.vorlagen.length > 0
            ? data.vorlagen.map((v, i) => (
                <span key={v.id}>
                  {i > 0 && ", "}
                  <Link to="/dauerbelege/$id" params={{ id: v.id }}>
                    {v.name}
                  </Link>
                </span>
              ))
            : "Dauerbeleg"}
          . {VORLAGE_HINWEIS}
        </span>
      </div>
    );
  }
  if (data.zustand === "abgelegt") {
    return (
      <div className="banner" role="status">
        <Icon name="info" />
        <span>
          Abgelegt als kein Buchungsbeleg{` (${ablegenGrundText(doc.abgelegtGrund)}`}
          {doc.abgelegtAm ? `, am ${formatDate(doc.abgelegtAm)}` : ""}). Der Beleg bleibt im Archiv und als Anlage erhalten.
          {inhaber && (
            <>
              {" "}
              <button type="button" className="btn btn-sm" disabled={busy} onClick={onRueckgaengig}>
                Rückgängig
              </button>
            </>
          )}
        </span>
      </div>
    );
  }
  return null;
}

/** Statt der Positionsliste einer Vorlagegrundlage: der Abschlag laut Schreiben aus der Auslesung (#3298) */
export function AbschlagLautSchreiben({ doc }: { doc: Detail["document"] }) {
  return (
    <section className="card stack" aria-label="Abschlag laut Schreiben">
      <p className="small muted" style={{ margin: 0 }}>
        Vorlagegrundlage
      </p>
      <p style={{ margin: 0 }}>
        Abschlag laut Schreiben: <strong>{formatEuro(doc.gross)}</strong>
      </p>
      <p className="small muted" style={{ margin: 0 }}>
        Keine Buchungspositionen: Der Beleg wird nicht gebucht, gebucht wird über den Dauerbeleg.
      </p>
    </section>
  );
}
