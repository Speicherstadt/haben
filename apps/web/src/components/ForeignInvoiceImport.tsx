import { useState } from "react";
import { readForeignInvoice } from "../server/functions/fremdrechnung.ts";
import { Field } from "./Field.tsx";
import { FilePicker } from "./FilePicker.tsx";
import { ForeignCancellationForm } from "./ForeignCancellationForm.tsx";
import { ForeignCorrectionForm } from "./ForeignCorrectionForm.tsx";
import { ForeignCorrectionBeforeStartForm } from "./ForeignCorrectionBeforeStartForm.tsx";
import { ForeignInvoiceForm } from "./ForeignInvoiceForm.tsx";
import { FehlerBanner } from "./ForeignInvoiceParts.tsx";

export type Read = Awaited<ReturnType<typeof readForeignInvoice>>;

/**
 * Rechnung aus einem Fremdsystem übernehmen (#660): Original-PDF wählen, die Angaben prüfen (bei einer E-Rechnung kommen sie
 * aus der Datei) und übernehmen. Nummer und PDF bleiben, gebucht wird wie beim Festschreiben einer eigenen Rechnung.
 */
export function ForeignInvoiceImport({
  onClose,
  onAdopted,
  vorgabe,
}: {
  onClose: () => void;
  /** Statt zur Rechnung zu springen: etwa zur nächsten wartenden Rechnung unter „Zu übernehmen“ */
  onAdopted?: () => void;
  /** Eine wartende Datei aus Postfach oder REST-API; `quelle` sagt, wie sie kam, etwa „Per E-Mail von Webshop“ */
  vorgabe?: { file: File; data: Read; postfach: string; quelle: string };
}) {
  const [read, setRead] = useState<{ file: File; data: Read } | null>(vorgabe ?? null);
  const [error, setError] = useState<string | null>(null);
  // Nach dem Ablegen im Archiv gibt es nichts mehr zu wählen
  const [abgelegt, setAbgelegt] = useState(false);

  async function choose(file: File | null) {
    setRead(null);
    setError(null);
    if (!file) return;
    const form = new FormData();
    form.set("file", file);
    try {
      setRead({ file, data: await readForeignInvoice({ data: form }) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Die Datei lässt sich nicht lesen.");
    }
  }

  return (
    <section className="card form-card" aria-labelledby="fremdrechnung-heading">
      <div className="form-card-head">
        <h2 id="fremdrechnung-heading">Ausgangsrechnung hochladen</h2>
        <p className="muted">
          Für Rechnungen, die ein anderes Programm geschrieben und verschickt hat, und deren Stornos und Korrekturen. Auch eine Gutschrift, die dein Kunde für
          dich ausgestellt hat (Gutschriftverfahren), übernimmst du hier. Nummer und PDF bleiben unverändert, die Rechnung wird wie eine eigene gebucht und
          läuft danach durch Bankabgleich und Mahnwesen.
        </p>
      </div>
      {!abgelegt && (
        <div className="form-section">
          <FehlerBanner text={error} />
          {vorgabe ? (
            <p className="muted" style={{ margin: 0 }}>
              {vorgabe.quelle}: <span className="mono small">{vorgabe.file.name}</span>
            </p>
          ) : (
            <Field label="Original der Rechnung, des Stornos oder der Korrektur (PDF, auch ZUGFeRD)">
              {(control) => <FilePicker {...control} accept="application/pdf,.pdf" onChange={(e) => void choose(e.target.files?.[0] ?? null)} />}
            </Field>
          )}
        </div>
      )}
      {read?.data.proposal.cancels ? (
        <ForeignCancellationForm
          key={read.file.name + read.file.size + read.file.lastModified}
          file={read.file}
          proposal={read.data.proposal}
          cancels={read.data.proposal.cancels}
          postfach={vorgabe?.postfach}
          onAdopted={onAdopted}
          onClose={onClose}
        />
      ) : read?.data.proposal.korrigiert ? (
        <ForeignCorrectionForm
          key={read.file.name + read.file.size + read.file.lastModified}
          file={read.file}
          proposal={read.data.proposal}
          korrigiert={read.data.proposal.korrigiert}
          postfach={vorgabe?.postfach}
          onAdopted={onAdopted}
          onClose={onClose}
        />
      ) : read?.data.proposal.vorStart ? (
        <ForeignCorrectionBeforeStartForm
          key={read.file.name + read.file.size + read.file.lastModified}
          file={read.file}
          read={read.data}
          vorStart={read.data.proposal.vorStart}
          postfach={vorgabe?.postfach}
          onAdopted={onAdopted}
          onArchiviert={() => setAbgelegt(true)}
          onClose={onClose}
        />
      ) : read ? (
        <ForeignInvoiceForm
          key={read.file.name + read.file.size + read.file.lastModified}
          file={read.file}
          read={read.data}
          postfach={vorgabe?.postfach}
          onAdopted={onAdopted}
          onClose={onClose}
        />
      ) : (
        <div className="actions form-footer">
          <button type="button" className="btn" onClick={onClose}>
            Abbrechen
          </button>
        </div>
      )}
    </section>
  );
}
