import { type DarlehenTeil, formatEuro } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { TrimmedList } from "../../components/TrimmedList.tsx";
import { formatDate } from "../../lib/format.ts";
import type { Darlehenszahlung } from "../../server/modules/bank/index.ts";

/* Karte „Zahlungen“ am Darlehen (#325): der Verlauf von Auszahlung und Raten, je Umsatz eine Zeile */

const TEIL: Record<DarlehenTeil, string> = { auszahlung: "Auszahlung", tilgung: "Tilgung", zins: "Zinsen", gebuehr: "Gebühren" };

/** „Rate“ heißt eine Zahlung aus mehreren Teilen, außer die Bank zieht von der Auszahlung etwas ab */
function zahlungsname({ teile }: Darlehenszahlung): string {
  if (teile.some((t) => t.teil === "auszahlung")) return TEIL.auszahlung;
  return teile.length > 1 ? "Rate" : TEIL[teile[0]!.teil];
}

/** „Tilgung 800,00 € · Zinsen 40,00 €“; mit Vorzeichen nur, wenn die Teile sich gegenrechnen, etwa eine einbehaltene Gebühr */
function teiletext(teile: Darlehenszahlung["teile"]): string {
  const gegenlaeufig = new Set(teile.map((t) => Math.sign(t.betrag))).size > 1;
  return teile.map((t) => `${TEIL[t.teil]} ${formatEuro(gegenlaeufig ? t.betrag : Math.abs(t.betrag))}`).join(" · ");
}

export function Zahlungen({ zahlungen }: { zahlungen: readonly Darlehenszahlung[] }) {
  return (
    <section className="card" aria-labelledby="zahlungen-heading">
      <h2 id="zahlungen-heading">Zahlungen</h2>
      {zahlungen.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          Noch keine Zahlung. Auszahlung und Raten ordnest du im <Link to="/bank">Bankabgleich</Link> zu.
        </p>
      ) : (
        <div>
          <TrimmedList items={zahlungen} noun="Zahlungen" title="Zahlungen" renderItem={(zahlung) => <Zeile key={zahlung.umsatz} zahlung={zahlung} />} />
        </div>
      )}
    </section>
  );
}

/** Der Name führt auf den Umsatz, darunter bei mehreren Teilen ihre Beträge */
function Zeile({ zahlung }: { zahlung: Darlehenszahlung }) {
  return (
    <div className="history-row">
      <div>
        <Link to="/bank" search={{ umsatz: zahlung.umsatz, konto: "alle", filter: "alle" }}>
          {zahlungsname(zahlung)} vom {formatDate(zahlung.datum)}
        </Link>
        {zahlung.teile.length > 1 && <div className="small muted">{teiletext(zahlung.teile)}</div>}
      </div>
      {/* Bricht die Zeile am Handy um, bleibt der Betrag rechts unter den anderen */}
      <span className="amount" style={{ marginLeft: "auto" }}>
        {formatEuro(zahlung.betrag)}
      </span>
    </div>
  );
}
