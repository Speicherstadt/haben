import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useState } from "react";
import { formatDate } from "../lib/format.ts";
import { type Notice, useAction } from "../lib/use-action.ts";
import { datumFehler, useSubmitCheck } from "../lib/use-submit-check.ts";
import { nachgeholtText } from "../lib/zahlungsdienstleister-text.ts";
import { backfillPspBankCreditsFn } from "../server/functions/zahlungsdienstleister.ts";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";
import { FormDialog } from "./FormDialog.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import type { PspVerbindung } from "./ZahlungsdienstleisterFormular.tsx";

/** „Bankgutschriften nachholen …“ an einer Verbindung (#2504); `grenzen` sind der früheste und der späteste Tag, der geht */
export function BankgutschriftenDialog({
  verbindung,
  grenzen,
  onClose,
  onFertig,
}: {
  verbindung: PspVerbindung;
  grenzen: NonNullable<PspVerbindung["nachholbar"]>;
  onClose: () => void;
  onFertig: (meldung: Notice) => void;
}) {
  const router = useRouter();
  const nachholen = useServerFn(backfillPspBankCreditsFn);
  const [von, setVon] = useState("");
  const [bis, setBis] = useState(grenzen.bis);
  const { busy, notice, run } = useAction();
  const { form, error, check } = useSubmitCheck({
    von: datumFehler(von, grenzen.von, grenzen.bis),
    bis: von !== "" && bis !== "" && bis < von ? "„Bis“ liegt vor „Von“." : datumFehler(bis, grenzen.von, grenzen.bis),
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    void run(async () => {
      try {
        const ergebnis = await nachholen({ data: { id: verbindung.id, von, bis } });
        onFertig({ tone: ergebnis.meldungen.length > 0 ? "info" : "ok", text: `${verbindung.name}: ${nachgeholtText(ergebnis)}` });
      } finally {
        // Auch nach einem Fehler: Der Lauf steht im Abrufprotokoll, ein Konflikt an der Verbindung
        await router.invalidate();
      }
    });
  }

  return (
    <FormDialog open title={`${verbindung.name}: Bankgutschriften nachholen`} onClose={onClose} gesperrt={busy}>
      <form ref={form} onSubmit={onSubmit} aria-label={`Bankgutschriften für ${verbindung.name} nachholen`} noValidate>
        <p style={{ marginBottom: 0 }}>
          Zahlst du per Lastschrift, gleicht eine Gutschrift vom Bankkonto die Zahlung in diesem Konto aus. Fehlt sie in Haben, holst du sie hier für einen
          Zeitraum nach, auch vor dem ersten Abruf. Was schon im Konto steht, lässt Haben aus.
        </p>
        <p style={{ margin: 0 }}>
          Wähle einen Zeitraum, dessen Zahlungen schon im Konto stehen: Ohne sie erhöht eine Gutschrift nur das Guthaben. Übernommene Umsätze lassen sich nicht
          löschen.
        </p>
        <fieldset className="fieldset-plain" disabled={busy}>
          <div className="form-row cols-2">
            <Field label="Von" hint={`Frühestens ${formatDate(grenzen.von)}`} error={error("von")}>
              {(control) => <DatumFeld {...control} required min={grenzen.von} max={grenzen.bis} value={von} onChange={setVon} />}
            </Field>
            <Field label="Bis" hint={`Spätestens ${formatDate(grenzen.bis)}`} error={error("bis")}>
              {(control) => <DatumFeld {...control} required min={grenzen.von} max={grenzen.bis} value={bis} onChange={setBis} />}
            </Field>
          </div>
        </fieldset>
        <NoticeBanner notice={notice} />
        <div className="actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Hole nach …" : "Nachholen"}
          </button>
        </div>
      </form>
    </FormDialog>
  );
}
