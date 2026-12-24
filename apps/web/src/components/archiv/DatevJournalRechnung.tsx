import { formatEuro } from "@haben/core";
import { NoticeBanner } from "../NoticeBanner.tsx";
import { JournalZahlen, ProblemeTabelle, RcFaelleTabelle, zahllastName } from "./DatevJournalVorschau.tsx";
import type { DatevJournal } from "./use-datev-journal.ts";

/** Schritt „Buchen“ vor der Rückfrage: Fälle des § 13b, Probleme und Zahlen, für jede Quelle eines DATEV-Stapels gleich */
export function DatevJournalRechnung(props: {
  journal: DatevJournal;
  disabled: boolean;
  /** Was bei Problemen als Nächstes zu tun ist */
  rat: string;
  onRechnen: () => void;
}) {
  const { journal, disabled, rat, onRechnen } = props;
  const { vorschau, ergebnis, action, offen } = journal;
  const probleme = vorschau?.probleme ?? [];
  // Auch nach einem Fehler beim ersten Rechnen, sonst bliebe nur, von vorn zu beginnen
  const zuRechnen = journal.aktiv && !ergebnis && (vorschau !== null || !action.busy);
  return (
    <div className="stack" ref={journal.pruefung.form}>
      {action.busy && (
        <p className="small muted" role="status" style={{ margin: 0 }}>
          Haben rechnet die Zahlen aus. Bei vielen Buchungen dauert das etwas.
        </p>
      )}
      {probleme.length > 0 && <ProblemeTabelle probleme={probleme} gesamt={vorschau!.problemeGesamt} fokus={journal.fokus} />}
      {vorschau && vorschau.rc.length > 0 && (
        <RcFaelleTabelle
          fokus={journal.fokus && !ergebnis && probleme.length === 0}
          rc={vorschau.rc}
          faelle={journal.faelle}
          disabled={disabled}
          fehler={journal.pruefung.error}
          onChange={journal.setFall}
        />
      )}
      {zuRechnen && (
        <div className="stack">
          <p className="small" role="status" style={{ margin: 0 }}>
            {probleme.length > 0
              ? `${problemText(vorschau!.problemeGesamt)} ${rat}`
              : offen > 0
                ? offenText(offen)
                : "Bitte die Zahlen neu berechnen, bevor du buchst."}
          </p>
          <div className="actions">
            <button type="button" className="btn" disabled={disabled} onClick={onRechnen}>
              Zahlen berechnen
            </button>
          </div>
        </div>
      )}
      <NoticeBanner notice={action.notice} />
      {/* Immer im Dokument, sonst sagen Screenreader den Wechsel oft nicht an */}
      <p className="visually-hidden" role="status">
        {ergebnis && !action.busy ? "Die Zahlen sind berechnet." : ""}
      </p>
      {ergebnis && <JournalZahlen ergebnis={ergebnis} fokus={journal.fokus} />}
    </div>
  );
}

const offenText = (offen: number) => `Bei ${offen === 1 ? "einer Rechnung" : `${offen} Rechnungen`} gibt es keinen Vorschlag. Bitte wähle dort den Fall.`;
const problemText = (n: number) => `${n === 1 ? "Ein Punkt verhindert" : `${n} Punkte verhindern`} das Buchen, gebucht ist nichts.`;

/** Buchungen nach § 13b, bei denen der Vorschlag ohne eigene Wahl gilt */
const nurVorgeschlagen = ({ vorschau, faelle }: Pick<DatevJournal, "vorschau" | "faelle">) =>
  vorschau?.rc.filter((b) => !b.gebucht && !faelle[b.externalId]).length ?? 0;

/** Ergebnis und Umsatzsteuer für die Rückfrage, dazu was Haben beim § 13b nur vorgeschlagen hat */
export const journalFakten = ({ ergebnis, ...journal }: Pick<DatevJournal, "ergebnis" | "vorschau" | "faelle">) => [
  ...(ergebnis?.jahre ?? []).map((j) => ({ label: `Ergebnis ${j.jahr}`, value: formatEuro(j.ergebnis), strong: true })),
  ...(ergebnis?.umsatzsteuer ?? []).map((z) => ({
    label: `${zahllastName(z.zahllast)} Umsatzsteuer ${z.jahr}`,
    value: formatEuro(Math.abs(z.zahllast)),
    strong: true,
  })),
  ...(ergebnis && nurVorgeschlagen(journal) > 0 ? [{ label: "§ 13b, unveränderte Vorschläge", value: String(nurVorgeschlagen(journal)) }] : []),
];

export const Festgeschrieben = () => (
  <p>
    Die Buchungen werden festgeschrieben. Löschen oder ändern lassen sie sich danach nicht mehr, auch der Fall des § 13b steht dann fest; ein neuer Import mit
    anderer Auswahl wird abgelehnt.
  </p>
);
