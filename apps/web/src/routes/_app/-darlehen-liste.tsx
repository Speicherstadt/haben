import { formatEuro } from "@haben/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { DatumFeld } from "../../components/DatumFeld.tsx";
import { Field } from "../../components/Field.tsx";
import { ScrollTable } from "../../components/ScrollTable.tsx";
import { nachPruefung } from "../../lib/felder-pruefen.ts";
import { formatDate } from "../../lib/format.ts";
import { useHeute } from "../../lib/heute.ts";
import { ERSTES_DATUM, LETZTES_DATUM } from "../../lib/jahre.ts";
import type { getLoans } from "../../server/functions/darlehen.ts";
import { kostenstellenText, VorgabenDialog, zinskontoText, zinskontoWaehlbar } from "./-darlehen-vorgaben.tsx";

/* Karte „Bestand“ der Seite Darlehen: je Darlehen Konto, Restschuld bei der Übernahme und Bestand, heute oder an einem Tag (#325) */

type Data = Awaited<ReturnType<typeof getLoans>>;
type Loan = Data["loans"][number];

/** Tag, zu dem die Liste den Bestand zeigt; leer = heute. Er steht in der Adresse */
function BestandAm({ am }: { am: string | null }) {
  const navigate = useNavigate();
  const formular = useRef<HTMLFormElement>(null);
  const gezeigt = useRef(am);
  useEffect(() => {
    if (gezeigt.current === am) return;
    gezeigt.current = am;
    // Nach „Zurück“ zeigt das Feld wieder den Tag aus der Adresse (wie FreierZeitraum)
    formular.current?.reset();
  }, [am]);
  return (
    <form
      ref={formular}
      noValidate
      className="form-row cols-3 align-end"
      aria-label="Bestand an einem Tag"
      onSubmit={nachPruefung((e) => {
        e.preventDefault();
        const tag = String(new FormData(e.currentTarget).get("am"));
        void navigate({ to: "/darlehen", search: tag ? { am: tag } : {}, resetScroll: false });
      })}
    >
      <Field label="Bestand am (leer = heute)">
        {(control) => <DatumFeld {...control} name="am" min={ERSTES_DATUM} max={LETZTES_DATUM} defaultValue={am ?? ""} />}
      </Field>
      <div>
        <button type="submit" className="btn">
          Anzeigen
        </button>
      </div>
    </form>
  );
}

export function Bestand({ bestand }: { bestand: Loan["bestand"] }) {
  return bestand === null ? <span className="muted">vor der Übernahme</span> : formatEuro(bestand);
}

function Tabelle({ data, onAendern }: { data: Data; onAendern: (loan: Loan) => void }) {
  const { loans, kostenstellen, ownAccounts, am } = data;
  // Ohne aktive Kostenstelle gibt es nur noch eine gesetzte Vorgabe zu zeigen oder zu leeren
  const waehlbar = kostenstellen.some((k) => !k.archivedAt);
  const hatVorgabe = (l: Loan) => Boolean(l.defaultKost1Id || l.defaultKost2Id);
  const mitKostenstellen = waehlbar || loans.some(hatVorgabe);
  const mitZinskonto = loans.some((l) => zinskontoWaehlbar(ownAccounts, l));
  return (
    <ScrollTable className="report-table">
      <caption className="visually-hidden">Darlehen mit Bestand{am && ` am ${formatDate(am)}`}</caption>
      <thead>
        <tr>
          <th scope="col">Darlehen</th>
          <th scope="col">Konto</th>
          <th scope="col" className="num">
            Bestand{am && ` am ${formatDate(am)}`}
          </th>
          <th scope="col" className="num">
            Restschuld beim Anlegen
          </th>
          {mitKostenstellen && <th scope="col">Kostenstellen</th>}
          {mitZinskonto && <th scope="col">Zinskonto</th>}
          {(mitKostenstellen || mitZinskonto) && (
            <th scope="col">
              <span className="visually-hidden">Aktionen</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {loans.map((l) => (
          <tr key={l.id}>
            <th scope="row">
              <Link to="/darlehen/$id" params={{ id: l.id }} search={am ? { am } : {}}>
                {l.name}
              </Link>
            </th>
            <td className="mono">
              <Link to="/konten/$konto" params={{ konto: l.account }}>
                {l.account}
              </Link>
            </td>
            <td className="num">
              <Bestand bestand={l.bestand} />
            </td>
            <td className="num">
              {formatEuro(l.openingBalance)}
              {l.openingDate ? ` am ${formatDate(l.openingDate)}` : ""}
            </td>
            {mitKostenstellen && <td>{kostenstellenText(kostenstellen, l)}</td>}
            {mitZinskonto && <td>{zinskontoText(ownAccounts, l.interestOwnAccountId)}</td>}
            {(mitKostenstellen || mitZinskonto) && (
              <td>
                {(waehlbar || hatVorgabe(l) || zinskontoWaehlbar(ownAccounts, l)) && (
                  <button type="button" className="btn btn-sm" aria-label={`Ändern: Vorgaben von ${l.name}`} onClick={() => onAendern(l)}>
                    Ändern
                  </button>
                )}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </ScrollTable>
  );
}

/** Sagt nach „Anzeigen“ an, was sich ohne Wechsel des Fokus geändert hat; steht deshalb immer da */
function Ansage({ data }: { data: Data }) {
  return (
    <p className="visually-hidden" aria-live="polite">
      Bestand {data.am ? `am ${formatDate(data.am)}` : "heute"}
      {data.abweichungen.length > 0 && ", mit Hinweis unter der Tabelle"}
    </p>
  );
}

export function DarlehenListe({ data }: { data: Data }) {
  const heute = useHeute();
  const [aendern, setAendern] = useState<Loan | null>(null);
  return (
    <section className="card" aria-labelledby="darlehen-heading">
      <h2 id="darlehen-heading" style={{ margin: 0, fontSize: 16 }}>
        Bestand
      </h2>
      <p className="muted small" style={{ margin: 0 }}>
        Auszahlung, Tilgung, Zinsen und Gebühren ordnest du im <Link to="/bank">Bankabgleich</Link> zu; eine Rate teilst du dort mit „Aufteilen“ in Tilgung,
        Zinsen und Gebühr. Tilgung und Auszahlung ändern den Gewinn nicht, Zinsen und Gebühren sind Schuldzinsen.
      </p>
      {data.loans.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          Hier stehen deine Darlehen mit Restschuld; das erste legst du unten im Formular „Darlehen anlegen“ an.
        </p>
      ) : (
        <>
          <BestandAm am={data.am} />
          <Ansage data={data} />
          {data.am !== null && data.am > heute && (
            <p className="field-hint" style={{ margin: 0 }}>
              Künftige Raten sind nicht eingerechnet.
            </p>
          )}
          <Tabelle data={data} onAendern={setAendern} />
        </>
      )}
      {data.abweichungen.map((text) => (
        <div key={text} className="banner banner-warn banner-aktion" role="note">
          <span>{text}</span>
          <Link to="/buchungen/neu" className="btn btn-sm">
            Buchung erfassen
          </Link>
        </div>
      ))}
      {aendern && <VorgabenDialog loan={aendern} kostenstellen={data.kostenstellen} accounts={data.ownAccounts} onClose={() => setAendern(null)} />}
    </section>
  );
}
