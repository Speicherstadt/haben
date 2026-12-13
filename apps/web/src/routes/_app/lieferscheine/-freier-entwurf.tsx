import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { ContactCombobox, savedAsChoice } from "../../../components/ContactCombobox.tsx";
import { DatumFeld } from "../../../components/DatumFeld.tsx";
import {
  AnschriftFelder,
  anschriftFehler,
  anschriftWerte,
  DeliveryAddressFields,
  deliveryAddressInput,
  deliveryErrors,
  deliveryValues,
  deliveryNachKundenwechsel,
} from "../../../components/DeliveryAddressFields.tsx";
import { Field } from "../../../components/Field.tsx";
import { Icon } from "../../../components/Icon.tsx";
import { NewContactDialog } from "../../../components/NewContactDialog.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { Optionsfelder } from "../../../components/Optionsfelder.tsx";
import { formatDate } from "../../../lib/format.ts";
import { ERSTES_JAHR, LETZTES_JAHR } from "../../../lib/jahre.ts";
import { useAction } from "../../../lib/use-action.ts";
import { useFokusNachSperre } from "../../../lib/use-fokus-nach-sperre.ts";
import { datumFehler, useSubmitCheck } from "../../../lib/use-submit-check.ts";
import { finalizeDeliveryNoteDraft, type getDeliveryNoteDetail, removeDeliveryNote, saveFreeDeliveryNote } from "../../../server/functions/delivery-notes.ts";
import { FreeLines, freeLine, freeLineErrors, freeLinesInput } from "./-freie-positionen.tsx";
import { quantityWithUnit } from "./-mengen.tsx";

/*
 * Entwurf eines freien Lieferscheins ohne Auftragsbestätigung (#390): Empfänger aus den Kontakten oder nur für diesen
 * Lieferschein eingetippt, Positionen frei oder aus den Artikeln. Eine abweichende Lieferanschrift gibt es nur beim
 * Kontakt; wer eintippt, tippt gleich den Lieferort. Beim Wählen des Kunden gilt seine Vorgabe wie im Rechnungseditor (#913).
 */

type Detail = Awaited<ReturnType<typeof getDeliveryNoteDetail>>;
type Choices = NonNullable<Detail["freeChoices"]>;
type RecipientKind = "contact" | "typed";

/** Mit {KUNDENNR} im Nummernformat bekäme ein Empfänger ohne Kontakt keine Nummer; die Option ist dann gesperrt (#390) */
const recipientKinds = (needsContact: boolean) =>
  [
    { value: "contact", label: "Kunde aus den Kontakten" },
    {
      value: "typed",
      label: "Empfänger ohne Kontakt",
      gesperrt: needsContact ? (
        <>
          Das{" "}
          <Link to="/einstellungen" search={{ bereich: "rechnungen" }}>
            Nummernformat
          </Link>{" "}
          braucht eine Kundennummer. Leg den Empfänger als Kontakt an.
        </>
      ) : undefined,
    },
  ] as const;

function useFreeDraft(data: Detail, choices: Choices) {
  const [issueDate, setIssueDate] = useState(data.issueDate);
  const [deliveryDate, setDeliveryDate] = useState(data.deliveryDate);
  const [note, setNote] = useState(data.note);
  const [kind, setKind] = useState<RecipientKind>(data.recipient ? "typed" : "contact");
  const [contactId, setContactId] = useState(data.contactId ?? "");
  const [recipient, setRecipient] = useState(anschriftWerte(data.recipient));
  const [delivery, setDelivery] = useState(deliveryValues(data.deliveryAddress, data.lieferanschriften));
  const [newContacts, setNewContacts] = useState<Choices["contacts"]>([]);
  const contacts = [...choices.contacts, ...newContacts.filter((n) => !choices.contacts.some((c) => c.id === n.id))];
  const [lines, setLines] = useState(() => (data.lines.length ? data.lines.map(freeLine) : [freeLine()]));
  const min = `${ERSTES_JAHR}-01-01`;
  const max = `${LETZTES_JAHR}-12-31`;
  const noRecipientErrors = { deliveryName: null, deliveryStrasse: null, deliveryPlz: null, deliveryOrt: null };
  const errors: Record<string, string | null> = {
    issueDate: datumFehler(issueDate, min, max),
    deliveryDate: datumFehler(deliveryDate, min, max),
    contact: kind === "contact" && !contactId ? "Wähle den Kunden, an den geliefert wird." : null,
    // Ein Entwurf von vor {KUNDENNR} im Nummernformat: erst beim Festschreiben, nicht beim Speichern
    kind: kind === "typed" && choices.recipientNeedsContact ? "Wähle einen Kunden aus den Kontakten." : null,
    ...(kind === "typed" ? anschriftFehler(recipient) : noRecipientErrors),
    // Lieferanschrift nur beim Kontakt; ihre Fehler unter eigenen Schlüsseln, die Felder des Empfängers heißen wie ihre
    ...Object.fromEntries(Object.entries(kind === "contact" ? deliveryErrors(delivery) : {}).map(([k, v]) => [`liefer.${k}`, v])),
    ...freeLineErrors(lines),
  };
  // Der Kunde des Entwurfs fehlt in der Auswahl, wenn er archiviert ist; Land und Lieferanschriften kommen dann mit dem Entwurf
  const previousContact = { name: data.customer, land: data.customerLand, lieferanschriften: data.lieferanschriften };
  const contact = contacts.find((c) => c.id === contactId) ?? (contactId === data.contactId ? previousContact : undefined);
  /** Lieferanschrift (#913): die Vorgabe des neuen Kunden; ohne Vorgabe fällt nur eine gespeicherte des bisherigen weg */
  const chooseContact = (value: string, created?: Choices["contacts"][number]) => {
    if (value !== contactId) setDelivery(deliveryNachKundenwechsel(delivery, (created ?? contacts.find((c) => c.id === value))?.lieferanschriften));
    setContactId(value);
  };
  const draft = () => ({
    issueDate,
    deliveryDate,
    note,
    contactId: kind === "contact" && contactId ? contactId : null,
    recipient: kind === "typed" ? recipient : null,
    deliveryAddress: kind === "contact" ? deliveryAddressInput(delivery) : null,
    lines: freeLinesInput(lines),
  });
  return {
    ...{ issueDate, setIssueDate, deliveryDate, setDeliveryDate, note, setNote, kind, setKind, contactId, chooseContact, contact },
    ...{ recipient, setRecipient, delivery, setDelivery, lines, setLines, min, max, errors, draft, contacts, setNewContacts },
  };
}

type Form = ReturnType<typeof useFreeDraft>;

export function FreeDraft({ data, choices }: { data: Detail; choices: Choices }) {
  const router = useRouter();
  const navigate = useNavigate();
  const save = useServerFn(saveFreeDeliveryNote);
  const remove = useServerFn(removeDeliveryNote);
  const finalize = useServerFn(finalizeDeliveryNoteDraft);
  const { busy, notice, run } = useAction();
  useFokusNachSperre(busy);
  const form = useFreeDraft(data, choices);
  const check = useSubmitCheck<string>(form.errors);
  const [confirm, setConfirm] = useState<"delete" | "finalize" | null>(null);
  // Speichern geht ohne Kunden; erst das Festschreiben braucht ihn
  const onSave = () =>
    check.check(["contact", "kind"]) &&
    run(async () => {
      await save({ data: { id: data.id, draft: form.draft() } });
      await router.invalidate();
    }, "Entwurf gespeichert.");
  const onFinalize = () =>
    run(async () => {
      setConfirm(null);
      await save({ data: { id: data.id, draft: form.draft() } });
      await finalize({ data: data.id });
      await router.invalidate();
      document.getElementById("lieferschein-titel")?.focus();
    });
  const onDelete = () =>
    run(async () => {
      setConfirm(null);
      await remove({ data: data.id });
      await navigate({ to: "/lieferscheine" });
    });
  return (
    <form
      ref={check.form}
      noValidate
      className="card"
      aria-label="Lieferscheinentwurf"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave();
      }}
    >
      <NoticeBanner notice={notice} />
      {data.replaces && <CorrectionNotice replaces={data.replaces} />}
      <fieldset className="fieldset-plain stack" disabled={busy}>
        <RecipientFields form={form} needsContact={choices.recipientNeedsContact} error={(key) => check.error(key)} />
        <div className="form-grid">
          <Field label="Datum" error={check.error("issueDate")}>
            {(control) => <DatumFeld {...control} min={form.min} max={form.max} value={form.issueDate} onChange={form.setIssueDate} required />}
          </Field>
          <Field label="Lieferdatum" error={check.error("deliveryDate")}>
            {(control) => <DatumFeld {...control} min={form.min} max={form.max} value={form.deliveryDate} onChange={form.setDeliveryDate} required />}
          </Field>
        </div>
        <FreeLines lines={form.lines} setLines={form.setLines} units={choices.units} articles={choices.articles} error={(key) => check.error(key)} />
        <Field label="Hinweis auf dem Lieferschein (optional)">
          {(control) => <textarea {...control} rows={3} value={form.note} onChange={(e) => form.setNote(e.target.value)} />}
        </Field>
        <div className="actions">
          <button type="button" className="btn btn-danger" onClick={() => setConfirm("delete")}>
            Entwurf löschen
          </button>
          <button type="submit" className="btn">
            Entwurf speichern
          </button>
          <button type="button" className="btn btn-primary" onClick={() => check.check() && setConfirm("finalize")}>
            Festschreiben
          </button>
        </div>
      </fieldset>
      <FinalizeDialog form={form} replaces={data.replaces} open={confirm === "finalize"} onConfirm={() => void onFinalize()} onClose={() => setConfirm(null)} />
      <ConfirmDialog
        open={confirm === "delete"}
        title="Entwurf löschen?"
        confirmLabel="Entwurf löschen"
        danger
        onConfirm={() => void onDelete()}
        onClose={() => setConfirm(null)}
      >
        Der Entwurf verschwindet, eine Nummer ist noch nicht vergeben.
      </ConfirmDialog>
    </form>
  );
}

function CorrectionNotice({ replaces }: { replaces: NonNullable<Detail["replaces"]> }) {
  return (
    <div className="banner banner-info" role="status">
      <Icon name="info" />
      <span>
        Korrektur zu{" "}
        <Link to="/lieferscheine/$id" params={{ id: replaces.id }}>
          Lieferschein {replaces.number}
        </Link>
        : Beim Festschreiben ersetzt er ihn.
      </span>
    </div>
  );
}

function FinalizeDialog(props: { form: Form; replaces: Detail["replaces"]; open: boolean; onConfirm: () => void; onClose: () => void }) {
  const { form, replaces } = props;
  const customer = form.kind === "typed" ? form.recipient.name : (form.contact?.name ?? "");
  return (
    <ConfirmDialog
      open={props.open}
      title="Lieferschein festschreiben?"
      confirmLabel="Festschreiben"
      facts={[
        { label: form.kind === "typed" ? "Empfänger" : "Kunde", value: customer },
        { label: "Lieferdatum", value: formatDate(form.deliveryDate) },
        ...form
          .draft()
          .lines.filter((line) => line.quantity > 0)
          .map((line, i) => ({ label: `${i + 1}. ${line.description}`, value: quantityWithUnit(line.quantity, line.unit) })),
      ]}
      onConfirm={props.onConfirm}
      onClose={props.onClose}
    >
      Er bekommt die nächste Nummer und bleibt danach unverändert.
      {replaces && ` Er ersetzt Lieferschein ${replaces.number}.`}
    </ConfirmDialog>
  );
}

/** Kunde aus den Kontakten mit seiner Lieferanschrift, oder Empfänger nur für diesen Lieferschein */
function RecipientFields({ form, needsContact, error }: { form: Form; needsContact: boolean; error: (key: string) => string | undefined }) {
  // Neuer Kontakt im selben Schritt, wie bei der Auftragsbestätigung; er steht danach in der Auswahl
  const [newName, setNewName] = useState<string | null>(null);
  return (
    <>
      <Optionsfelder label="Lieferschein an" options={recipientKinds(needsContact)} value={form.kind} onChange={form.setKind} error={error("kind")} />
      {form.kind === "contact" ? (
        <>
          <Field label="Kunde" error={error("contact")}>
            {(control) => (
              <ContactCombobox
                {...control}
                rolle="kunde"
                contacts={form.contacts}
                contactId={form.contactId}
                onChoose={(id) => form.chooseContact(id)}
                onCreate={setNewName}
                required
              />
            )}
          </Field>
          <DeliveryAddressFields
            value={form.delivery}
            onChange={form.setDelivery}
            customerLand={form.contact?.land ?? "DE"}
            saved={form.contact?.lieferanschriften ?? []}
            error={(key) => error(`liefer.${key}`)}
          />
        </>
      ) : (
        <div className="form-grid delivery-address">
          <AnschriftFelder
            value={form.recipient}
            onChange={(patch) => form.setRecipient((current) => ({ ...current, ...patch }))}
            error={(key) => error(key)}
          />
        </div>
      )}
      <NewContactDialog
        rolle="kunde"
        name={newName}
        onClose={() => setNewName(null)}
        onPickExisting={(id) => form.chooseContact(id)}
        onSaved={(contact) => {
          const created = { ...savedAsChoice(contact), land: contact.land ?? "DE", lieferanschriften: [] };
          form.setNewContacts((previous) => [...previous, created]);
          form.chooseContact(contact.id, created);
        }}
      />
    </>
  );
}
