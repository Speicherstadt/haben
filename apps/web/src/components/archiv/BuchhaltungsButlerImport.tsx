import { formatEuro, type ReverseChargeIn } from "@haben/core";
import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { formatDate, formatDateTime } from "../../lib/format.ts";
import { useAction } from "../../lib/use-action.ts";
import { useFokusNachSperre } from "../../lib/use-fokus-nach-sperre.ts";
import { useSubmitCheck } from "../../lib/use-submit-check.ts";
import type { getMigration } from "../../server/functions/archive.ts";
import { importBuchhaltungsbutler, previewBuchhaltungsbutlerImport, previewBuchhaltungsbutlerJournal } from "../../server/functions/buchhaltungsbutler.ts";
import { ConfirmDialog } from "../ConfirmDialog.tsx";
import { Field } from "../Field.tsx";
import { FilePicker } from "../FilePicker.tsx";
import { Icon } from "../Icon.tsx";
import { NoticeBanner } from "../NoticeBanner.tsx";
import { ScrollBox } from "../ScrollTable.tsx";
import { nachPruefung } from "../../lib/felder-pruefen.ts";
import { type JournalErgebnis, type JournalVorschau, JournalZahlen, RcFaelleTabelle, zahllastName } from "./BhbJournalVorschau.tsx";

type MigrationData = Awaited<ReturnType<typeof getMigration>>;
type ImportRow = NonNullable<MigrationData["bbImport"]>;
type Preview = Awaited<ReturnType<typeof previewBuchhaltungsbutlerImport>>;
type Result = Awaited<ReturnType<typeof importBuchhaltungsbutler>>;

function formData(files: File[], journal?: { faelle: Record<string, ReverseChargeIn>; pruefwert: string | null }) {
  const data = new FormData();
  for (const file of files) data.append("files", file);
  if (journal) data.append("journal", JSON.stringify(journal));
  return data;
}

/** Vorschau des Buchens: probeweise gebucht auf dem Server, nach jeder geänderten Auswahl neu zu rechnen */
function useJournal(files: File[]) {
  const vorschauFn = useServerFn(previewBuchhaltungsbutlerJournal);
  const action = useAction();
  const [buchen, setBuchen] = useState(false);
  const [vorschau, setVorschau] = useState<JournalVorschau | null>(null);
  const [faelle, setFaelle] = useState<Record<string, ReverseChargeIn>>({});
  // Die Zahlen gelten nur für die Auswahl, mit der sie gerechnet sind
  const [veraltet, setVeraltet] = useState(false);
  const [ueberKnopf, setUeberKnopf] = useState(false);
  const offen = vorschau?.rc.filter((b) => !b.fall && !faelle[b.externalId]).map((b) => b.externalId) ?? [];
  const pruefung = useSubmitCheck(Object.fromEntries(offen.map((id) => [id, "Wähle den Fall."])));

  const rechne = () =>
    action.run(async () => {
      setVorschau(await vorschauFn({ data: formData(files, { faelle, pruefwert: null }) }));
      setVeraltet(false);
    });
  function zuruecksetzen() {
    setBuchen(false);
    setVorschau(null);
    setFaelle({});
    setVeraltet(false);
    action.setNotice(null);
  }
  function waehle(an: boolean) {
    if (!an) return zuruecksetzen();
    setBuchen(true);
    setUeberKnopf(false);
    void rechne();
  }
  /** Über den Knopf: erst, wenn jeder Fall gewählt ist, sonst lüde der Browser den ganzen Export umsonst hoch */
  function rechneNeu(): boolean {
    if (!pruefung.check()) return false;
    setUeberKnopf(true);
    void rechne();
    return true;
  }
  function setFall(id: string, fall: ReverseChargeIn) {
    setFaelle((alt) => ({ ...alt, [id]: fall }));
    setVeraltet(true);
  }
  return {
    buchen,
    waehle,
    vorschau,
    ergebnis: veraltet ? null : (vorschau?.ergebnis ?? null),
    faelle,
    setFall,
    offen: offen.length,
    pruefung,
    rechneNeu,
    ueberKnopf,
    veralten: () => setVeraltet(true),
    zuruecksetzen,
    action,
  };
}

export function BuchhaltungsButlerImport({ initial }: { initial: ImportRow | null }) {
  const router = useRouter();
  const previewFn = useServerFn(previewBuchhaltungsbutlerImport);
  const importFn = useServerFn(importBuchhaltungsbutler);
  const previewAction = useAction();
  const importAction = useAction();
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [confirming, setConfirming] = useState(false);
  const journal = useJournal(files);
  const { ergebnis } = journal;
  const busy = previewAction.busy || importAction.busy || journal.action.busy;
  useFokusNachSperre(busy);

  function onPreview(event: FormEvent) {
    event.preventDefault();
    journal.zuruecksetzen();
    void previewAction.run(async () => setPreview(await previewFn({ data: formData(files) })));
  }

  async function onImport() {
    const ok = await importAction.run(async () => {
      setResult(await importFn({ data: formData(files, ergebnis ? { faelle: journal.faelle, pruefwert: ergebnis.pruefwert } : undefined) }));
      setConfirming(false);
      setPreview(null);
      journal.zuruecksetzen();
      await router.invalidate();
    });
    // Haben kann die Bücher seit der Vorschau geändert vorfinden: erst neu rechnen, dann noch einmal
    if (ok) return;
    journal.veralten();
    // Mit den Zahlen verschwindet auch der Knopf
    importAction.setNotice((notice) => notice && { ...notice, fokus: true });
  }

  const done = result || (initial?.status === "fertig" ? initial : null);
  return (
    <section className={`card stack${done ? " step-done" : ""}`} aria-labelledby="bb-import-heading">
      <div className="step-head">
        <span className="step-num">{done ? <Icon name="check" /> : "1"}</span>
        <h2 id="bb-import-heading" style={{ margin: 0 }}>
          BuchhaltungsButler-Exporte prüfen und importieren
        </h2>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Lade die ZIP-Datei des DATEV-Exports mit Belegen so hoch, wie du sie heruntergeladen hast, auch über mehrere Jahre. Einzelne Dateien gehen ebenso:{" "}
        <code>EXTF_Buchungsstapel.csv</code> und <code>Belege.zip</code>, dazu der BB Standardexport, wenn du ihn hast. Kontenrahmen, Rechtsform und
        Versteuerungsart liest Haben aus den Firmendaten.
      </p>
      <form noValidate className="stack" onSubmit={nachPruefung(onPreview)}>
        <Field label="BuchhaltungsButler-Exporte" hint="Der Testlauf schreibt noch nichts in die Datenbank.">
          {(control) => (
            <FilePicker
              {...control}
              multiple
              accept=".zip,.csv"
              required
              disabled={busy}
              onChange={(event) => {
                setFiles(Array.from(event.target.files ?? []));
                setPreview(null);
                setResult(null);
                importAction.setNotice(null);
                journal.zuruecksetzen();
              }}
            />
          )}
        </Field>
        <div className="actions">
          <button type="submit" className="btn" disabled={files.length === 0 || busy}>
            {previewAction.busy ? "Prüfe Export …" : "Testlauf starten"}
          </button>
        </div>
      </form>
      <NoticeBanner notice={previewAction.notice} />
      {preview && <PreviewFacts preview={preview} />}
      {preview && (
        <JournalWahl
          journal={journal}
          disabled={busy}
          onRechnen={() => {
            // Der Grund, aus dem das Buchen scheiterte, gilt nur für die alten Zahlen
            if (journal.rechneNeu()) importAction.setNotice(null);
          }}
        />
      )}
      {preview && (journal.buchen ? ergebnis : !preview.ohneBelege) && (
        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={() => setConfirming(true)} disabled={busy}>
            {importAction.busy ? "Importiere …" : ergebnis ? "Archivieren und buchen" : "Diese Daten importieren"}
          </button>
        </div>
      )}
      <NoticeBanner notice={importAction.notice} />
      {result && <Fertig result={result} />}
      {!result && initial && <LastImport run={initial} />}
      <Rueckfrage open={confirming} preview={preview} ergebnis={ergebnis} onConfirm={() => void onImport()} onClose={() => setConfirming(false)} />
    </section>
  );
}

function JournalWahl({ journal, disabled, onRechnen }: { journal: ReturnType<typeof useJournal>; disabled: boolean; onRechnen: () => void }) {
  const { vorschau, ergebnis, action, offen } = journal;
  // Auch nach einem Fehler beim ersten Rechnen, sonst bliebe nur, den Haken neu zu setzen
  const zuRechnen = journal.buchen && !ergebnis && (vorschau !== null || !action.busy);
  return (
    <div className="stack" ref={journal.pruefung.form}>
      <div className="checkbox-hinted">
        <label className="checkbox">
          <input
            type="checkbox"
            checked={journal.buchen}
            disabled={disabled}
            aria-describedby="bb-journal-hint"
            onChange={(event) => journal.waehle(event.target.checked)}
          />
          Auch ins Journal buchen
        </label>
        <span id="bb-journal-hint" className="field-hint">
          Damit stehen die Jahre in deinen Büchern, mit Jahresergebnis und Umsatzsteuer. Vorher siehst du die Zahlen; gebucht ist endgültig. Ohne Haken wird der
          Export nur archiviert.
        </span>
      </div>
      {action.busy && (
        <p className="small muted" role="status" style={{ margin: 0 }}>
          Haben rechnet die Zahlen aus. Bei vielen Buchungen dauert das etwas.
        </p>
      )}
      {vorschau && vorschau.rc.length > 0 && (
        <RcFaelleTabelle rc={vorschau.rc} faelle={journal.faelle} disabled={disabled} fehler={journal.pruefung.error} onChange={journal.setFall} />
      )}
      {zuRechnen && (
        <div className="stack">
          <p className="small" role="status" style={{ margin: 0 }}>
            {offen > 0 ? offenText(offen) : "Bitte die Zahlen neu berechnen, bevor du buchst."}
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
      {ergebnis && <JournalZahlen ergebnis={ergebnis} fokus={journal.ueberKnopf} />}
    </div>
  );
}

const offenText = (offen: number) => `Bei ${offen === 1 ? "einer Rechnung" : `${offen} Rechnungen`} gibt es keinen Vorschlag. Bitte wähle dort den Fall.`;

function Fertig({ result }: { result: Result }) {
  const meldung = useRef<HTMLDivElement>(null);
  // Der Knopf, der importiert hat, ist weg
  useEffect(() => meldung.current?.focus(), []);
  const archiviert = result.ohneBelege
    ? `Import abgeschlossen: Buchungsstapel mit ${result.bookings} Buchungen archiviert, ohne Belege.`
    : `Import abgeschlossen: ${result.vouchers} Belege und ${result.files} PDFs aus ${result.bookings} Buchungen übernommen.`;
  return (
    <div ref={meldung} tabIndex={-1} className="banner banner-ok" role="status">
      <span>
        {archiviert}
        {result.journal && (
          <>
            {" "}
            {result.journal.neu} Buchungen stehen neu im <Link to="/buchungen">Journal</Link>.
          </>
        )}
      </span>
    </div>
  );
}

function Rueckfrage(props: { open: boolean; preview: Preview | null; ergebnis: JournalErgebnis | null; onConfirm: () => void; onClose: () => void }) {
  const { open, preview, ergebnis, onConfirm, onClose } = props;
  const facts = preview
    ? [
        { label: jahrLabel(preview), value: jahreText(preview) },
        { label: "Belege", value: String(preview.vouchers) },
        { label: "PDFs", value: String(preview.files) },
        { label: "Buchungen", value: String(preview.bookings) },
        ...(ergebnis?.jahre ?? []).map((j) => ({ label: `Ergebnis ${j.jahr}`, value: formatEuro(j.ergebnis), strong: true })),
        ...(ergebnis?.umsatzsteuer ?? []).map((z) => ({
          label: `${zahllastName(z.zahllast)} Umsatzsteuer ${z.jahr}`,
          value: formatEuro(Math.abs(z.zahllast)),
          strong: true,
        })),
      ]
    : [];
  return (
    <ConfirmDialog
      open={open}
      title={ergebnis ? "BuchhaltungsButler-Daten archivieren und buchen?" : "BuchhaltungsButler-Daten unveränderlich importieren?"}
      confirmLabel={ergebnis ? "Archivieren und buchen" : "Import starten"}
      danger
      facts={facts}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p>Die Originalexporte, Belege und PDFs werden unveränderlich archiviert. Bereits vorhandene Dateien und Belege werden übersprungen.</p>
      {ergebnis && (
        <p>
          Die Buchungen werden festgeschrieben. Löschen oder ändern lassen sie sich danach nicht mehr, auch der Fall des § 13b steht dann fest; ein neuer Import
          mit anderer Auswahl wird abgelehnt.
        </p>
      )}
    </ConfirmDialog>
  );
}

const jahrLabel = ({ jahre }: Preview) => (new Set(jahre.map((j) => j.year)).size > 1 ? "Geschäftsjahre" : "Geschäftsjahr");
const jahreText = ({ jahre }: Preview) => [...new Set(jahre.map((j) => j.year))].join(", ");

function PreviewFacts({ preview }: { preview: Preview }) {
  return (
    <div className="stack" aria-live="polite">
      <div className="progress-facts">
        <div>
          <span className="small muted">{jahrLabel(preview)}</span>
          <strong>{jahreText(preview)}</strong>
        </div>
        <div>
          <span className="small muted">Buchungen</span>
          <strong>{preview.bookings}</strong>
        </div>
        <div>
          <span className="small muted">Belege</span>
          <strong>{preview.vouchers}</strong>
        </div>
        <div>
          <span className="small muted">PDFs</span>
          <strong>{preview.files}</strong>
        </div>
        <div>
          <span className="small muted">Ohne Beleg</span>
          <strong>{preview.withoutReceipt}</strong>
        </div>
      </div>
      {preview.jahre.length > 1 && <JahreTabelle jahre={preview.jahre} />}
      {preview.ohneBelege ? (
        <div className="banner banner-warn" role="status">
          Buchungsstapel ohne Fehler gelesen, aber es sind keine Belege dabei. Buchen kannst du ihn trotzdem; deine Buchungen haben dann kein Original im
          Archiv. Besser ist die ZIP-Datei mit Belegen, du kannst sie auch später noch hochladen.
        </div>
      ) : (
        <div className="banner banner-ok" role="status">
          Testlauf ohne Fehler: Alle Buchungsnummern, Beträge, Konten und PDF-Zuordnungen stimmen überein.
        </div>
      )}
      {preview.warnings.map((warning) => (
        <div className="banner banner-info" role="status" key={warning}>
          {warning}
        </div>
      ))}
    </div>
  );
}

function JahreTabelle({ jahre }: { jahre: Preview["jahre"] }) {
  return (
    <ScrollBox label="Export je Geschäftsjahr">
      <table className="data-table" aria-label="Export je Geschäftsjahr">
        <thead>
          <tr>
            <th>Jahr</th>
            <th>Zeitraum</th>
            <th className="num">Buchungen</th>
            <th className="num">Belege</th>
            <th className="num">PDFs</th>
            <th className="num">Ohne Beleg</th>
          </tr>
        </thead>
        <tbody>
          {jahre.map((j) => (
            <tr key={j.dateFrom}>
              <td>{j.year}</td>
              <td>{j.dateFrom && j.dateTo ? `${formatDate(j.dateFrom)} – ${formatDate(j.dateTo)}` : ""}</td>
              <td className="num">{j.bookings}</td>
              <td className="num">{j.vouchers}</td>
              <td className="num">{j.files}</td>
              <td className="num">{j.withoutReceipt}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
  );
}

function LastImport({ run }: { run: ImportRow }) {
  return (
    <div className="small muted">
      Letzter Import: {run.status} · {run.progress.imported} übernommen, {run.progress.skipped} übersprungen, {run.progress.files} Dateien ·{" "}
      {formatDateTime(run.finishedAt ?? run.updatedAt)}
      {run.error && <div className="banner banner-danger">{run.error}</div>}
    </div>
  );
}
