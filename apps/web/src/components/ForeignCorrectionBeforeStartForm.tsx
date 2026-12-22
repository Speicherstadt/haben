import { formatEuro, kalenderjahr } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { fehlerFelder } from "../lib/format.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { adoptKorrekturVorStartFn, type readForeignInvoice } from "../server/functions/fremdrechnung.ts";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { replaceContactChoice, savedAsChoice } from "./ContactCombobox.tsx";
import { Abgelegt, BezahltFrage, Lage } from "./ForeignCorrectionBeforeStartParts.tsx";
import { CustomerSection, FormMessages, KUNDE_FEHLT, UebernahmeRueckfrage } from "./ForeignInvoiceParts.tsx";
import { NewContactDialog } from "./NewContactDialog.tsx";

type Read = Awaited<ReturnType<typeof readForeignInvoice>>;
type VorStart = NonNullable<Read["proposal"]["vorStart"]>;

/**
 * Was die E-Rechnung nach ihrer Art ist: 384 ist eine berichtigte Rechnung. Eine Gutschrift (381) kann alles aufheben oder
 * nur einen Teil, auch Haben schreibt beides so (packages/dokumente/src/daten.ts)
 */
export const korrekturArt = (typeCode: string) => (typeCode === "384" ? "Korrektur" : "Storno oder Korrektur");

/**
 * Storno oder Rechnungskorrektur aus dem Fremdsystem zu einer Rechnung vor dem Start in Haben (#2911): Die Rechnung steht in
 * den alten Büchern. War sie dort bezahlt, bucht Haben die Korrektur, und die Rückzahlung mindert die Steuer; sonst legt
 * Haben das Original nur im Archiv ab. Nummer, Datum und Beträge kommen aus der E-Rechnung und sind nicht änderbar.
 */
export function ForeignCorrectionBeforeStartForm({
  file,
  read,
  vorStart,
  postfach,
  onAdopted,
  onArchiviert,
  onClose,
}: {
  file: File;
  read: Read;
  vorStart: VorStart;
  /** Eintrag unter „Zu übernehmen“ (Postfach oder REST-API), aus dem die Datei kommt */
  postfach?: string;
  /** Statt zur Korrektur zu springen: etwa zur nächsten wartenden Datei unter „Zu übernehmen“ */
  onAdopted?: () => void;
  /** Das Original liegt im Archiv; die Dateiauswahl darüber hat ihre Arbeit getan */
  onArchiviert?: () => void;
  onClose: () => void;
}) {
  const p = read.proposal;
  const { error, busy, archiviert, kundeFehler, setKundeFehler, adopt } = useKorrekturVorStart({ file, postfach, onAdopted, onArchiviert });
  const [bezahlt, setBezahlt] = useState<boolean | null>(null);
  const [customers, setCustomers] = useState(read.customers);
  const [contactId, setContactId] = useState(p.contactId ?? "");
  const [newContactName, setNewContactName] = useState<string | null>(null);
  const [frage, setFrage] = useState(false);
  const pruefung = useSubmitCheck({
    bezahlt: bezahlt === null ? `Bitte angeben, ob die Rechnung ${vorStart.number} im alten Programm bezahlt war.` : null,
    kunde: bezahlt && !contactId ? KUNDE_FEHLT : null,
  });
  const art = korrekturArt(vorStart.typeCode);
  const absenden = () => void adopt({ ...(bezahlt ? { contactId } : {}), number: p.number, issueDate: p.issueDate, bezahlt });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pruefung.check()) setFrage(true);
  }

  if (archiviert) return <Abgelegt vorStart={vorStart} issueDate={p.issueDate} voranmeldung={read.voranmeldung} onClose={onClose} />;

  return (
    <>
      <form
        ref={pruefung.form}
        noValidate
        onSubmit={submit}
        aria-label="Storno oder Korrektur vor dem Start"
        style={{ display: "flex", flexDirection: "column" }}
      >
        <FormMessages warnings={p.warnings} error={error} />
        <Lage vorStart={vorStart} number={p.number} issueDate={p.issueDate} />
        {!vorStart.problem && (
          <BezahltFrage
            vorStart={vorStart}
            issueDate={p.issueDate}
            voranmeldung={read.voranmeldung}
            bezahlt={bezahlt}
            onBezahlt={(wert) => {
              setBezahlt(wert);
              setKundeFehler(null);
            }}
            error={pruefung.error("bezahlt")}
          />
        )}
        {bezahlt && !vorStart.problem && (
          <CustomerSection
            proposal={p}
            customers={customers}
            contactId={contactId}
            error={pruefung.error("kunde")}
            vomServer={kundeFehler}
            onContactId={(id) => {
              setContactId(id);
              setKundeFehler(null);
            }}
            onNewContact={setNewContactName}
            onContactSaved={(saved) => setCustomers((list) => replaceContactChoice(list, saved, "kunde"))}
          />
        )}
        <div className="actions form-footer">
          <button type="button" className="btn" onClick={onClose}>
            Abbrechen
          </button>
          {!vorStart.problem && (
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {knopf(bezahlt, art, busy)}
            </button>
          )}
        </div>
      </form>
      {bezahlt ? (
        <UebernahmeRueckfrage
          open={frage}
          title={`${art} ${p.number} übernehmen?`}
          confirmLabel={`${art} übernehmen`}
          facts={[
            { label: "Nummer", value: p.number },
            { label: "Kunde", value: customers.find((c) => c.id === contactId)?.name ?? "" },
            { label: "Betrag", value: formatEuro(vorStart.gross), strong: true },
          ]}
          onConfirm={absenden}
          onClose={() => setFrage(false)}
        />
      ) : (
        <ConfirmDialog
          open={frage}
          title={`Original ${p.number} im Archiv ablegen?`}
          confirmLabel="Im Archiv ablegen"
          facts={[
            { label: "Nummer", value: p.number },
            { label: "Jahr", value: String(kalenderjahr(p.issueDate)) },
          ]}
          onConfirm={absenden}
          onClose={() => setFrage(false)}
        >
          <p>Haben bucht nichts.</p>
        </ConfirmDialog>
      )}
      <NewContactDialog
        rolle="kunde"
        name={newContactName}
        onSaved={(saved) => {
          setCustomers((list) => [...list.filter((c) => c.id !== saved.id), savedAsChoice(saved)]);
          setContactId(saved.id);
        }}
        onPickExisting={setContactId}
        onClose={() => setNewContactName(null)}
      />
    </>
  );
}

/** Aufschrift der Hauptaktion je nach Antwort auf die Frage nach der Zahlung */
function knopf(bezahlt: boolean | null, art: string, busy: boolean): string {
  if (bezahlt === null) return "Weiter";
  if (busy) return bezahlt ? "Übernehme …" : "Lege ab …";
  return bezahlt ? `${art} übernehmen` : "Im Archiv ablegen";
}

/** Absenden an den Server: gebucht geht es zur Korrektur, abgelegt bleibt die Meldung stehen */
function useKorrekturVorStart({
  file,
  postfach,
  onAdopted,
  onArchiviert,
}: {
  file: File;
  postfach?: string | undefined;
  onAdopted?: (() => void) | undefined;
  onArchiviert?: (() => void) | undefined;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [kundeFehler, setKundeFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [archiviert, setArchiviert] = useState(false);

  async function adopt(korrektur: object) {
    const form = new FormData();
    form.set("file", file);
    form.set("korrektur", JSON.stringify(korrektur));
    if (postfach) form.set("postfach", postfach);
    setBusy(true);
    setError(null);
    setKundeFehler(null);
    try {
      const result = await adoptKorrekturVorStartFn({ data: form });
      setBusy(false);
      if (onAdopted) return onAdopted();
      if (result.status === "archiviert") {
        onArchiviert?.();
        return setArchiviert(true);
      }
      await router.navigate({ to: "/rechnungen/$id", params: { id: result.id } });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Die Korrektur konnte nicht übernommen werden.";
      (fehlerFelder(e).includes("contactId") ? setKundeFehler : setError)(message);
      setBusy(false);
    }
  }
  return { error, busy, archiviert, kundeFehler, setKundeFehler, adopt };
}
