import { bareinnahmeText, cashEntryLabel, formatEuro } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { errorMessage, formatDate } from "../../lib/format.ts";
import type { Notice } from "../../lib/use-action.ts";
import { type getCashBook, reverseCashEntryFn } from "../../server/functions/cash.ts";
import { BelegDialog, KassenzeileDateien, KassenzeileMenue } from "./-kasse-beleg.tsx";
import { KassenzeileText } from "./-kasse-zeile.tsx";

type Data = Awaited<ReturnType<typeof getCashBook>>;

/** Die Zeilen des gewählten Zeitraums mit Storno, Belegen und Eigenbeleg */
export function KassenListe({ data, rolle, onNotice }: { data: Data; rolle: string; onNotice: (n: Notice) => void }) {
  const router = useRouter();
  const reverse = useServerFn(reverseCashEntryFn);
  const [confirming, setConfirming] = useState<(typeof data.entries)[number] | null>(null);
  const [anhaengen, setAnhaengen] = useState<(typeof data.entries)[number] | null>(null);

  async function reverseNow(id: string) {
    try {
      const result = await reverse({ data: id });
      await router.invalidate();
      onNotice({ tone: "ok", text: `Storniert mit Nr. ${result.number}.` });
    } catch (error) {
      onNotice({ tone: "danger", text: errorMessage(error) });
    }
  }

  return (
    <section className="card" aria-label="Kassenbuch">
      <ConfirmDialog
        open={confirming !== null}
        title="Eintrag in der Kasse stornieren?"
        facts={
          confirming
            ? [
                { label: "Nummer", value: String(confirming.number) },
                { label: "Text", value: confirming.text },
                { label: "Betrag", value: `${confirming.amount > 0 ? "+" : ""}${formatEuro(confirming.amount)}`, strong: true },
              ]
            : undefined
        }
        confirmLabel="Stornieren"
        danger
        onConfirm={() => confirming && void reverseNow(confirming.id)}
        onClose={() => setConfirming(null)}
      >
        <p>Haben schreibt eine Gegenzeile mit neuer Nummer und heutigem Datum und bucht gegen.</p>
      </ConfirmDialog>
      {anhaengen && <BelegDialog zeile={anhaengen} onClose={() => setAnhaengen(null)} onNotice={onNotice} />}
      {data.entries.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          Keine Einträge im gewählten Zeitraum; Bareinnahmen und Barausgaben trägst du oben im Formular „Eintragen“ ein.
        </p>
      ) : (
        <div className="table">
          <div className="table-row head cash-cols">
            <div>Nr.</div>
            <div>Datum</div>
            <div>Text</div>
            <div className="num">Betrag</div>
            <div className="num">Bestand</div>
            <div />
          </div>
          {data.entries.map((e) => (
            <div key={e.id} className="table-row cash-cols">
              <div className="mono small muted">{e.number}</div>
              <div className="small muted">{formatDate(e.date)}</div>
              <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                <KassenzeileText zeile={e} rolle={rolle} />
                <span className="small muted" style={{ display: "block" }}>
                  {cashEntryLabel(e.kind, data.rechtsform)}
                  {e.partnerName && ` · ${e.partnerNumber} ${e.partnerName}`}
                  {e.invoiceNumber && ` ${e.invoiceNumber}`}
                  {e.taxTreatment && e.taxRate !== null && ` · ${bareinnahmeText({ behandlung: e.taxTreatment, steuersatz: e.taxRate })}`}
                  {e.recordedOn !== e.date && ` · erfasst am ${formatDate(e.recordedOn)}`}
                  {e.reversed && " · storniert"}
                </span>
                <KassenzeileDateien files={e.files} />
              </div>
              <div className="num" style={{ fontWeight: 600, color: e.amount < 0 ? "var(--ink)" : "var(--accent-ink)" }}>
                {e.amount > 0 ? "+" : ""}
                {formatEuro(e.amount)}
              </div>
              <div className="num muted">{formatEuro(e.balance)}</div>
              <div style={{ justifySelf: "end", display: "flex", alignItems: "center", gap: 4 }}>
                {e.kind !== "beleg" && e.kind !== "import" && !e.reversesId && !e.reversed && (
                  <button type="button" className="btn btn-sm" onClick={() => setConfirming(e)} aria-label={`Nr. ${e.number} stornieren`}>
                    Stornieren
                  </button>
                )}
                {e.takesFiles ? (
                  <KassenzeileMenue zeile={e} onAnhaengen={() => setAnhaengen(e)} />
                ) : (
                  // Platz des Menüs, damit die Knöpfe untereinander stehen
                  <span className="btn-icon" aria-hidden="true" />
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
