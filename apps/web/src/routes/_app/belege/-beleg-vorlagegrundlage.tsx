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
  if (!grund || grund === ABLEGEN_GRUND) return "";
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
    const angaben = [ablegenGrundText(doc.abgelegtGrund), doc.abgelegtAm ? `am ${formatDate(doc.abgelegtAm)}` : ""].filter(Boolean).join(", ");
    return (
      <div className="banner" role="status">
        <Icon name="info" />
        <span>
          Abgelegt als kein Buchungsbeleg{angaben ? ` (${angaben})` : ""}. Der Beleg bleibt im Archiv und als Anlage erhalten.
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

/*
 * Was statt der Positionsliste einer Vorlagegrundlage steht (#3298): bei „In Vorlage übernommen“ der Abschlag laut
 * Schreiben, bei „Abgelegt“ nur der Hinweis, dass der Beleg nicht gebucht wird. Ablegen trifft jedes offene Original,
 * auch ohne Abschlag und ohne Dauerbeleg; „Abschlag laut Schreiben“ und „gebucht wird über den Dauerbeleg“ gelten dort
 * nicht.
 */
export function OhnePositionen({ zustand, doc, zeilen }: { zustand: Detail["zustand"]; doc: Detail["document"]; zeilen: Detail["abschlag"] }) {
  if (zustand === "in_vorlage") return <AbschlagLautSchreiben doc={doc} zeilen={zeilen} />;
  return (
    <section className="card stack" aria-label="Abgelegt">
      <p className="small muted" style={{ margin: 0 }}>
        Abgelegt als kein Buchungsbeleg
      </p>
      <p className="small muted" style={{ margin: 0 }}>
        Keine Buchungspositionen: Der Beleg wird nicht gebucht.
      </p>
    </section>
  );
}

/**
 * Statt der Positionsliste einer Vorlagegrundlage: Betrag und Laufzeit laut Schreiben, dazu die Belegzeilen aus der
 * KI-Auslesung (#3298). Die gespeicherten Splits bleiben unsichtbar.
 */
export function AbschlagLautSchreiben({ doc, zeilen }: { doc: Detail["document"]; zeilen: Detail["abschlag"] }) {
  const laufzeit =
    doc.serviceFrom || doc.serviceTo
      ? [doc.serviceFrom ? formatDate(doc.serviceFrom) : "", doc.serviceTo ? formatDate(doc.serviceTo) : ""].filter(Boolean).join("–")
      : "";
  return (
    <section className="card stack" aria-label="Abschlag laut Schreiben">
      <p className="small muted" style={{ margin: 0 }}>
        Vorlagegrundlage
      </p>
      <p style={{ margin: 0 }}>
        Abschlag laut Schreiben: <strong>{formatEuro(doc.gross)}</strong>
        {laufzeit && <span> · Laufzeit: {laufzeit}</span>}
      </p>
      {zeilen.length > 0 && (
        <ul className="small" style={{ margin: 0 }}>
          {zeilen.map((z, i) => (
            <li key={i}>
              {z.beschreibung}: {formatEuro(z.netto)} netto ({z.satz / 100} %)
            </li>
          ))}
        </ul>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        Keine Buchungspositionen: Der Beleg wird nicht gebucht, gebucht wird über den Dauerbeleg.
      </p>
    </section>
  );
}
