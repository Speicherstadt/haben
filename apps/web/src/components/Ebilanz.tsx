import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ELSTER_KIND_LABEL, elsterNotice } from "../lib/elster.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/use-action.ts";
import { submitEbilanzFn } from "../server/functions/abschluss.ts";
import { ElsterSubmit, type ElsterSetup } from "./ElsterSubmit.tsx";
import { OutcomeStatus } from "./Status.tsx";
import { AbschlussVermerk, type AbschlussVermerkStand } from "./abschluss/AbschlussVermerk.tsx";
import { EinklappAbschnitt } from "./firma/EinklappAbschnitt.tsx";
import { useElsterAuftrag } from "../lib/use-elster-auftrag.ts";

interface EbilanzEntry {
  id: string;
  /** Art des Versuchs mit dem Etikett aus ELSTER_KIND_LABEL; der Verlauf der E-Bilanz zeigt Prüfung, Test und Sendung */
  kind: keyof typeof ELSTER_KIND_LABEL;
  ok: boolean;
  code: number;
  message: string;
  transferTicket: string | null;
  hasPdf: boolean;
  createdAt: Date;
}

export interface EbilanzData {
  /** HGB-Taxonomie des Wirtschaftsjahres, 6.9 oder 6.10 */
  taxonomie: string;
  issues: { tone: "fehler" | "hinweis"; text: string; companyData?: true }[];
  history: EbilanzEntry[];
  sent: EbilanzEntry | null;
  iabBerichtigung?: boolean;
  /** Außerhalb von Haben übermittelt (#2174), sonst null */
  vermerk: AbschlussVermerkStand | null;
}

/**
 * E-Bilanz (§ 5b EStG) auf der Abschluss-Seite: offene Punkte, Prüfen und Senden über ERiC, Verlauf. Daneben „Schon anders
 * übermittelt?“ für die E-Bilanz der Steuerberatung (#2174); ist sie vermerkt, fehlt das Senden.
 */
export function Ebilanz({ year, today, ebilanz, setup, closed }: { year: number; today: string; ebilanz: EbilanzData; setup: ElsterSetup; closed: boolean }) {
  const router = useRouter();
  const submit = useServerFn(submitEbilanzFn);
  const abwarten = useElsterAuftrag();
  const { busy, notice, setNotice, run } = useAction();
  const blocking = ebilanz.issues.some((i) => i.tone === "fehler");
  const lockedHint =
    ebilanz.sent && !ebilanz.iabBerichtigung
      ? "Schon übermittelt. Eine berichtigte E-Bilanz geht über die Steuerberatung oder das ELSTER-Portal."
      : closed
        ? undefined
        : `Echt senden lässt sich die E-Bilanz erst, wenn ${year} abgeschlossen ist.`;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 24, alignItems: "start" }}>
      <section className="card" aria-labelledby="ebilanz-heading">
        <h2 id="ebilanz-heading" style={{ marginTop: 0 }}>
          E-Bilanz {year}
        </h2>
        <p className="small muted" style={{ marginTop: 0, maxWidth: 760 }}>
          Bilanz und GuV als Steuerbilanz in der HGB-Taxonomie {ebilanz.taxonomie} an das Finanzamt (§ 5b EStG), mit Anlagenspiegel, Betriebsvermögensvergleich
          und dem Kontennachweis: jedes Konto mit Saldo auf seiner Position. Die Positionen kommen aus den Konten; was Haben nicht zuordnen kann, steht unten.
          Eine Überleitung von der Handels- zur Steuerbilanz rechnet Haben nicht: Gesendet wird, was gebucht ist. Nur die Anlagen gehen mit ihren steuerlichen
          Werten hinein, also mit Investitionsabzugsbetrag und Sonder-AfA nach § 7g EStG aus dem steuerlichen Abschreibungsplan.
        </p>
        {ebilanz.issues.length > 0 && (
          <ul className="stack" style={{ gap: 4 }} aria-label="Offene Punkte der E-Bilanz">
            {ebilanz.issues.map((i) => (
              <li key={i.text}>
                {i.text}
                {i.companyData && (
                  <>
                    {" "}
                    <Link to="/einstellungen" search={{ bereich: "firma" }}>
                      Zu den Firmendaten
                    </Link>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {ebilanz.history.length > 0 && <Verlauf history={ebilanz.history} />}
      </section>
      <div className="stack">
        {!ebilanz.vermerk && (
          <ElsterSubmit
            setup={setup}
            title={ebilanz.iabBerichtigung ? "E-Bilanz berichtigen" : "E-Bilanz übermitteln"}
            ready={!blocking}
            busy={busy}
            notice={notice}
            lockedHint={lockedHint}
            confirmTitle={ebilanz.iabBerichtigung ? `Berichtigte E-Bilanz ${year} verbindlich senden?` : `E-Bilanz ${year} verbindlich senden?`}
            confirmFacts={[
              { label: "Meldung", value: "E-Bilanz" },
              { label: "Zeitraum", value: String(year) },
            ]}
            confirmText={`Die E-Bilanz ${year} geht verbindlich an das Finanzamt.`}
            footer="„Nur prüfen“ lässt ERiC die E-Bilanz gegen die Taxonomie und die Plausibilitätsregeln prüfen, ohne zu senden. Die PIN wird nicht gespeichert."
            onSubmit={(kind, pin) =>
              run(async () => {
                const result = await abwarten(submit({ data: { year, kind, pin, berichtigung: ebilanz.iabBerichtigung } }));
                setNotice(elsterNotice(kind, result, "Übermittelt."));
                await router.invalidate();
              })
            }
          />
        )}
        {!ebilanz.sent && <EbilanzVermerk year={year} today={today} vermerk={ebilanz.vermerk} closed={closed} offenAnfangs={!setup.herstellerIdConfigured} />}
      </div>
    </div>
  );
}

/**
 * Außerhalb von Haben übermittelt: vermerkt als Karte, sonst zugeklappt „Schon anders übermittelt?“ wie der Abgabevermerk der
 * Jahreserklärungen. Ohne eigene Hersteller-ID kann Haben nicht senden; dann steht der Abschnitt anfangs offen (DESIGN.md).
 */
function EbilanzVermerk({
  year,
  today,
  vermerk,
  closed,
  offenAnfangs,
}: {
  year: number;
  today: string;
  vermerk: AbschlussVermerkStand | null;
  closed: boolean;
  offenAnfangs: boolean;
}) {
  const [offen, setOffen] = useState(offenAnfangs);
  const karte = (
    // Benannt nach der Überschrift: Ein Name mit „E-Bilanz <Jahr>“ träfe auch die Suche nach dem Abschnitt der E-Bilanz
    <section className="card" aria-labelledby="ebilanz-vermerk-heading">
      <h3 id="ebilanz-vermerk-heading" style={{ margin: 0 }}>
        Außerhalb von Haben übermittelt
      </h3>
      {!vermerk && (
        <p className="small muted" style={{ margin: 0 }}>
          Hat die Steuerberatung die E-Bilanz {year} übermittelt, etwa über DATEV, hältst du das hier mit dem Tag fest. Die Frist ist damit erledigt, und der
          Ablauf geht weiter zum Hinterlegen.
        </p>
      )}
      {closed || vermerk ? (
        <AbschlussVermerk art="ebilanz" year={year} today={today} vermerk={vermerk} />
      ) : (
        <p className="small" style={{ margin: 0 }}>
          Vermerken geht erst, wenn {year} abgeschlossen ist.
        </p>
      )}
    </section>
  );
  if (vermerk) return karte;
  return (
    <EinklappAbschnitt
      id="ebilanz-vermerk"
      titel="Schon anders übermittelt?"
      kurz="Übermittlung außerhalb von Haben vermerken"
      offen={offen}
      onOffen={setOffen}
    >
      {karte}
    </EinklappAbschnitt>
  );
}

/** Jeder Versuch mit Art, Ergebnis, Zeit und Ticket, das Protokoll daneben */
function Verlauf({ history }: { history: EbilanzEntry[] }) {
  return (
    <div aria-label="Verlauf der E-Bilanz" role="group">
      {history.map((entry) => (
        <div key={entry.id} className="history-row">
          <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
            <span style={{ fontWeight: 500 }}>
              {ELSTER_KIND_LABEL[entry.kind]} <OutcomeStatus ok={entry.ok}>{entry.ok ? "OK" : `Fehler ${entry.code}`}</OutcomeStatus>
            </span>
            <span className="small muted" style={{ overflowWrap: "anywhere" }}>
              {formatDateTime(entry.createdAt)}
              {entry.transferTicket ? ` · Ticket ${entry.transferTicket}` : ""}
              {!entry.ok ? ` · ${entry.message}` : ""}
            </span>
          </div>
          {entry.hasPdf && (
            <a href={`/api/protokoll/${entry.id}`} target="_blank" rel="noreferrer" className="small">
              Protokoll
            </a>
          )}
        </div>
      ))}
    </div>
  );
}
