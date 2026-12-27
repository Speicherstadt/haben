import { formatDate } from "../../lib/format.ts";

/** Eröffnungsbilanz im Jahr der Gründung (#4172), sobald das Stammkapital zum Gründungstag gebucht ist */
export function Eroeffnungsbilanz({ stichtag }: { stichtag: string }) {
  return (
    <section className="card" aria-labelledby="eroeffnungsbilanz-heading">
      <h2 id="eroeffnungsbilanz-heading" style={{ margin: 0 }}>
        Eröffnungsbilanz zum {formatDate(stichtag)}
      </h2>
      <p style={{ margin: 0, maxWidth: 760 }}>
        Damit beginnen die Bücher der Gesellschaft (§ 242 Abs. 1 HGB). Sie zeigt den Stand am Gründungstag, vor der Einzahlung. Die Geschäftsführung
        unterschreibt sie mit Datum. Ans Finanzamt geht sie elektronisch (§ 5b Abs. 1 EStG); das übernimmt die Steuerberatung, Haben übermittelt sie nicht.
      </p>
      <div className="actions" style={{ justifyContent: "flex-start" }}>
        <a className="btn" href="/api/eroeffnungsbilanz" download>
          Eröffnungsbilanz als PDF herunterladen
        </a>
      </div>
    </section>
  );
}
