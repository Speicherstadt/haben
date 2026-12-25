import { formatEuro, recurrenceLabel } from "@haben/core";
import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { formatDate } from "../lib/format.ts";
import { useAction } from "../lib/use-action.ts";
import { dismissDauerbelegVorschlag } from "../server/functions/dauerbelege.ts";
import type { Abbuchungsreihe } from "../server/modules/bank/index.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { MatchSummary } from "./MatchSummary.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

/*
 * Regelmäßige Abbuchung ohne Dauerbeleg (#4063): der Vorschlag am Umsatz und unter Auswertungen › Verträge. Angelegt wird der
 * Dauerbeleg erst im Formular, das sich ausgefüllt öffnet. Beide Teile bleiben nach „Nicht mehr vorschlagen“ stehen, bis die
 * Meldung gelesen ist: Der Knopf, auf dem der Fokus stand, ist dann weg.
 */

function useAblehnen() {
  const router = useRouter();
  const dismiss = useServerFn(dismissDauerbelegVorschlag);
  const { busy, notice, setNotice, run } = useAction();
  const ablehnen = async (reihe: Abbuchungsreihe) => {
    const gelungen = await run(async () => {
      await dismiss({ data: { transactionId: reihe.transactionIds[0]! } });
      await router.invalidate();
    });
    if (gelungen) setNotice({ tone: "ok", text: `Für „${reihe.counterpartyName}“ kommt kein Vorschlag mehr.`, fokus: true });
  };
  return { busy, notice, ablehnen };
}

function Knoepfe({ reihe, busy, onAblehnen }: { reihe: Abbuchungsreihe; busy: boolean; onAblehnen: (reihe: Abbuchungsreihe) => void }) {
  const [frage, setFrage] = useState(false);
  return (
    <div className="actions">
      <Link to="/dauerbelege/neu" search={{ umsatz: reihe.transactionIds[0] }} className="btn">
        Als Dauerbeleg anlegen
      </Link>
      <button type="button" className="btn" disabled={busy} onClick={() => setFrage(true)}>
        Nicht mehr vorschlagen
      </button>
      <ConfirmDialog
        open={frage}
        title={`Für „${reihe.counterpartyName}“ keinen Dauerbeleg mehr vorschlagen?`}
        confirmLabel="Nicht mehr vorschlagen"
        danger
        onConfirm={() => onAblehnen(reihe)}
        onClose={() => setFrage(false)}
      >
        <p>
          Das gilt für alle Abbuchungen dieser Gegenpartei, auch mit anderem Betrag, und lässt sich nicht zurücknehmen. Einen Dauerbeleg kannst du weiterhin
          selbst anlegen.
        </p>
      </ConfirmDialog>
    </div>
  );
}

/** Am Umsatz, in denselben Zeilen wie die übrigen Vorschläge; `reihe` ist null, wenn es keinen gibt */
export function AbbuchungsreiheAmUmsatz({ reihe }: { reihe: Abbuchungsreihe | null }) {
  const { busy, notice, ablehnen } = useAblehnen();
  if (!reihe && !notice) return null;
  return (
    <section aria-label="Regelmäßige Abbuchung" className="tx-reihe">
      <NoticeBanner notice={notice} />
      {reihe && (
        <>
          <MatchSummary
            label="Regelmäßige Abbuchung"
            title={recurrenceLabel(reihe.recurrence)}
            rows={[["Nächste Abbuchung", `etwa ${formatDate(reihe.nextDate)}`]]}
            reasons={[
              `${reihe.transactionIds.length} Abbuchungen über ${formatEuro(reihe.amount)} im gleichen Abstand`,
              "noch kein Dauerbeleg über diesen Betrag",
            ]}
            note="Mit einem Dauerbeleg legt Haben den Beleg zu jedem Termin selbst an. Das Formular öffnet sich ausgefüllt, gespeichert wird erst dort."
          />
          <Knoepfe reihe={reihe} busy={busy} onAblehnen={(r) => void ablehnen(r)} />
        </>
      )}
    </section>
  );
}

/** Alle Vorschläge unter Auswertungen › Verträge; ohne Vorschlag steht dort nichts */
export function AbbuchungsreihenKarte({ reihen }: { reihen: readonly Abbuchungsreihe[] }) {
  const { busy, notice, ablehnen } = useAblehnen();
  if (reihen.length === 0 && !notice) return null;
  return (
    <section className="card" aria-labelledby="abbuchungsreihen">
      <h2 id="abbuchungsreihen">Regelmäßige Abbuchungen ohne Dauerbeleg</h2>
      <NoticeBanner notice={notice} />
      {reihen.map((reihe) => (
        <div key={reihe.transactionIds[0]} className="history-row">
          <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
            <div>{reihe.counterpartyName}</div>
            <span className="small muted">
              {formatEuro(reihe.amount)} {recurrenceLabel(reihe.recurrence)} · nächste Abbuchung etwa {formatDate(reihe.nextDate)}
            </span>
          </div>
          <Knoepfe reihe={reihe} busy={busy} onAblehnen={(r) => void ablehnen(r)} />
        </div>
      ))}
    </section>
  );
}
