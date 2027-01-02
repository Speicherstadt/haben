import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useState } from "react";
import { useHeute } from "../lib/heute.ts";
import { useAction } from "../lib/use-action.ts";
import { datumFehler, useSubmitCheck } from "../lib/use-submit-check.ts";
import { VERSANDWEG_OPTIONEN, versandwegText } from "../lib/versandweg.ts";
import { markDispatchedFn } from "../server/functions/invoice-mail.ts";
import type { ManualDispatch } from "../server/modules/rechnungen/index.ts";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";
import { FormDialog } from "./FormDialog.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { Select } from "./Select.tsx";

/** „Als versendet markieren …“ (#4488): Die Rechnung ging nicht per E-Mail aus Haben zum Kunden */
export function VersendetDialog({
  invoiceId,
  titel,
  onClose,
  onDone,
}: {
  invoiceId: string;
  /** Art und Nummer, etwa „Rechnung RE-2026-0034“ */
  titel: string;
  onClose: () => void;
  /** Die Seite meldet den Erfolg: Der Auslöser ist dann weg, der Fokus geht auf die Meldung */
  onDone: (message: string) => void;
}) {
  const router = useRouter();
  const save = useServerFn(markDispatchedFn);
  const today = useHeute();
  const [sentOn, setSentOn] = useState(today);
  const [channel, setChannel] = useState<ManualDispatch["channel"]>("email");
  const [note, setNote] = useState("");
  const { busy, notice, run } = useAction();
  const { form, error, check } = useSubmitCheck({ sentOn: datumFehler(sentOn, "", today) });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    void run(async () => {
      await save({ data: { invoiceId, sentOn, channel, note } });
      // sync: erst der neue Stand, dann die Meldung; sonst rollt sie beim Neuladen wieder aus dem Bild
      await router.invalidate({ sync: true });
      onClose();
      onDone(`${titel} ist markiert: ${versandwegText({ channel, sentOn })}.`);
    });
  }

  return (
    <FormDialog open title="Als versendet markieren" onClose={onClose} gesperrt={busy}>
      <form ref={form} onSubmit={onSubmit} aria-label={`${titel} als versendet markieren`} noValidate>
        <p style={{ marginBottom: 0 }}>Für eine Rechnung, die du nicht per E-Mail aus Haben verschickt hast. Haben sendet dabei nichts.</p>
        <Field label="Versendet am" error={error("sentOn")}>
          {(control) => <DatumFeld {...control} required max={today} value={sentOn} onChange={setSentOn} />}
        </Field>
        <Field label="Weg">
          {(control) => (
            <Select {...control} value={channel} options={VERSANDWEG_OPTIONEN} onChange={(value) => setChannel(value as ManualDispatch["channel"])} />
          )}
        </Field>
        <Field label="Notiz (optional)" hint="Nur intern, etwa „Einschreiben“.">
          {(control) => <input {...control} type="text" maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} />}
        </Field>
        <NoticeBanner notice={notice} />
        <div className="actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Als versendet markieren
          </button>
        </div>
      </form>
    </FormDialog>
  );
}
