import { ACCOUNT_PURPOSES, compactIban, ibanProblem } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { Field } from "../../components/Field.tsx";
import { IbanInput } from "../../components/IbanInput.tsx";
import { FormDialog } from "../../components/FormDialog.tsx";
import type { ImportMessage } from "../../components/BankImportMeldungen.tsx";
import { errorMessage } from "../../lib/format.ts";
import { useSubmitCheck } from "../../lib/use-submit-check.ts";
import { addBankAccount } from "../../server/functions/bank.ts";
import { KartenFelder, kartenziffernProblem, SachkontoFeld, type SachkontoDaten } from "./-bank-sachkonto.tsx";

/**
 * Dialog „Konto hinzufügen“: ein Bankkonto ohne Abruf; über „Bank hinzufügen › Kontoauszüge als Datei“ (datei) mit dem
 * Hinweis auf den Import. Zahlungsdienstleister legt die Einrichtung unter „Zahlungsdienstleister hinzufügen“ an (#2008).
 */
export function NeuesKontoForm({
  datei = false,
  onClose,
  onCreated,
  onMessage,
  onZahlungsdienstleister,
  sachkonten,
}: {
  datei?: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
  onMessage: (messages: ImportMessage[]) => void;
  /** Öffnet „Zahlungsdienstleister hinzufügen“ */
  onZahlungsdienstleister: () => void;
  /** Auswahl des Sachkontos (#1853) */
  sachkonten: SachkontoDaten;
}) {
  const router = useRouter();
  const addAccount = useServerFn(addBankAccount);
  const [busy, setBusy] = useState(false);
  const [bankLedgerIndex, setBankLedgerIndex] = useState<number | null>(null);
  const [iban, setIban] = useState("");
  const [purpose, setPurpose] = useState<Zweck>("geschaeft");
  const [abrechnung, setAbrechnung] = useState(false);
  const [ziffern, setZiffern] = useState("");
  const karte = purpose === "kreditkarte";
  // Wie im Kontakt- und Firmenformular geprüft, nicht erst vom Server zurückgewiesen: Der Dialog bleibt offen, und
  // eine Meldung hinter ihm sähe niemand (DESIGN.md, Gesperrte Knöpfe: Ein Druck prüft die Angaben)
  const pruefung = useSubmitCheck(
    // Nur eine Kreditkarte darf ohne IBAN sein (#2615)
    { iban: karte && iban.trim() === "" ? null : ibanProblem(iban), ziffern: karte ? kartenziffernProblem(ziffern) : null },
    { feldregeln: true },
  );

  async function anlegen(name: string, iban: string) {
    setBusy(true);
    try {
      const data = karte
        ? { name, purpose, iban, cardClearingAccount: abrechnung, cardLast4: ziffern.trim() }
        : { name, purpose, iban, bankLedgerIndex: purpose === "privat" ? null : bankLedgerIndex };
      const { id } = await addAccount({ data });
      onClose();
      onCreated(id);
      await router.invalidate();
      onMessage([{ tone: "ok", text: "Konto angelegt. Jetzt die Umsätze importieren." }]);
    } catch (error) {
      onMessage([{ tone: "danger", text: errorMessage(error) }]);
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pruefung.check()) return;
    const form = new FormData(event.currentTarget);
    void anlegen(String(form.get("name")), compactIban(iban));
  }

  return (
    // Als Dialog, damit das Formular den Seitenkopf nicht aufschiebt (DESIGN.md, Dialoge)
    <FormDialog open title={datei ? "Konto für Kontoauszüge anlegen" : "Konto ohne Abruf anlegen"} onClose={onClose}>
      <form noValidate onSubmit={onSubmit} ref={pruefung.form} aria-label="Konto hinzufügen">
        {datei && (
          <p className="small muted" style={{ marginBottom: 0 }}>
            Danach importierst du die Kontoauszüge mit „Datei importieren“. DKB-Dateien und CAMT nennen die IBAN; dafür legt der Import das Konto auch selbst
            an.
          </p>
        )}
        <Field label="Name">{(control) => <input {...control} name="name" required placeholder="N26 Business" />}</Field>
        <ZweckUndKontoFelder
          purpose={purpose}
          onPurpose={setPurpose}
          iban={iban}
          onIban={setIban}
          sachkonten={sachkonten}
          bankLedgerIndex={bankLedgerIndex}
          onBankLedgerIndex={setBankLedgerIndex}
          abrechnung={abrechnung}
          onAbrechnung={setAbrechnung}
          ziffern={ziffern}
          onZiffern={setZiffern}
          fehler={pruefung.error}
        />
        <p className="small muted" style={{ margin: 0 }}>
          PayPal, Stripe, Amazon und andere Zahlungsdienstleister:{" "}
          <button type="button" className="link-button" onClick={onZahlungsdienstleister}>
            Zahlungsdienstleister hinzufügen
          </button>
        </p>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Konto anlegen
          </button>
        </div>
      </form>
    </FormDialog>
  );
}

type Zweck = keyof typeof ACCOUNT_PURPOSES;

/** Zweck, IBAN und das Konto im Kontenrahmen: Sachkonto, bei einer Kreditkarte ihre Kartenfelder (#2615) */
function ZweckUndKontoFelder({
  purpose,
  onPurpose,
  iban,
  onIban,
  sachkonten,
  bankLedgerIndex,
  onBankLedgerIndex,
  abrechnung,
  onAbrechnung,
  ziffern,
  onZiffern,
  fehler,
}: {
  purpose: Zweck;
  onPurpose: (purpose: Zweck) => void;
  iban: string;
  onIban: (iban: string) => void;
  sachkonten: SachkontoDaten;
  bankLedgerIndex: number | null;
  onBankLedgerIndex: (index: number | null) => void;
  abrechnung: boolean;
  onAbrechnung: (abrechnung: boolean) => void;
  ziffern: string;
  onZiffern: (ziffern: string) => void;
  fehler: (feld: "iban" | "ziffern") => string | undefined;
}) {
  const karte = purpose === "kreditkarte";
  return (
    <>
      <Field label="Zweck">
        {(control) => (
          <select {...control} value={purpose} onChange={(e) => onPurpose(e.target.value as Zweck)}>
            {Object.entries(ACCOUNT_PURPOSES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label={karte ? "IBAN (freiwillig)" : "IBAN"} error={fehler("iban")}>
        {(control) => (
          <IbanInput {...control} name="iban" required={!karte} value={iban} onChange={onIban} className="mono" spellCheck={false} autoCapitalize="off" />
        )}
      </Field>
      {karte ? (
        <KartenFelder
          daten={sachkonten}
          abrechnung={abrechnung}
          onAbrechnung={onAbrechnung}
          ziffern={ziffern}
          onZiffern={onZiffern}
          ziffernFehler={fehler("ziffern")}
        />
      ) : (
        purpose !== "privat" && <SachkontoFeld daten={sachkonten} wert={bankLedgerIndex} onChange={onBankLedgerIndex} />
      )}
    </>
  );
}

/** Rückfrage vor einem zweiten Konto für denselben Marktplatz */
export function MarktplatzRueckfrage({ marketplace, onConfirm, onClose }: { marketplace: string | undefined; onConfirm: () => void; onClose: () => void }) {
  return (
    <ConfirmDialog
      open={marketplace !== undefined}
      title={marketplace ? `Noch ein Konto für ${marketplace} anlegen?` : ""}
      confirmLabel="Konto trotzdem anlegen"
      onConfirm={onConfirm}
      onClose={onClose}
    >
      <p>
        Für {marketplace} gibt es schon ein Konto. Ein zweites ist möglich, etwa für ein zweites Verkäuferkonto am selben Marktplatz. Die Marktplatzprüfung
        sieht dann beide als passend an — beim Import wählst du selbst das richtige Konto.
      </p>
    </ConfirmDialog>
  );
}
