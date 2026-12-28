import type { ExpenseCategory, PriceMode } from "@haben/core";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useRef, useState } from "react";
import type { ContactChoice } from "../../../components/ContactCombobox.tsx";
import { newLine } from "../../../components/RecurringLines.tsx";
import { parseLine, positionenFehler } from "../../../lib/editor-lines.ts";
import { ERSTES_DATUM } from "../../../lib/jahre.ts";
import { newRequestId } from "../../../lib/request-id.ts";
import { useAction } from "../../../lib/use-action.ts";
import { datumFehler, useSubmitCheck } from "../../../lib/use-submit-check.ts";
import { finalizeSelfBilling, type getNewSelfBilling } from "../../../server/functions/self-billings.ts";

export type NewSelfBilling = Awaited<ReturnType<typeof getNewSelfBilling>>;

interface Fields {
  contactId: string;
  taxNumber: string;
  smallBusiness: boolean;
  serviceFrom: string;
  serviceTo: string;
  paymentTermDays: string;
  category: ExpenseCategory | "";
  priceMode: PriceMode;
  intro: string;
  note: string;
}

function taxNumberError(digits: string, supplier: Pick<ContactChoice, "ustId"> | undefined): string | null {
  if (digits) return /^\d{10,13}$/.test(digits) ? null : "Die Steuernummer hat 10 bis 13 Ziffern.";
  return supplier && !supplier.ustId ? "Ohne USt-IdNr. am Kontakt ist die Steuernummer Pflicht." : null;
}

/** Fehler je Feld; geprüft wird dasselbe noch einmal beim Festschreiben auf dem Server */
export function selfBillingErrors(fields: Fields, supplier: Pick<ContactChoice, "ustId"> | undefined, today: string): Record<string, string | null> {
  const { contactId, taxNumber, serviceFrom, serviceTo, paymentTermDays, category } = fields;
  return {
    contact: contactId ? null : "Lieferant fehlt.",
    taxNumber: taxNumberError(taxNumber.replace(/[\s/-]/g, ""), supplier),
    serviceFrom: serviceFrom && serviceTo && serviceFrom > serviceTo ? "Leistung von darf nicht nach Leistung bis liegen." : null,
    serviceTo: serviceTo > today ? "Die Leistung muss schon ausgeführt sein." : datumFehler(serviceTo, ERSTES_DATUM, today),
    paymentTermDays: /^\d{1,3}$/.test(paymentTermDays.trim()) && Number(paymentTermDays) <= 365 ? null : "Tage von 0 bis 365 eingeben.",
    category: category ? null : "Kategorie fehlt.",
  };
}

/** Zustand des Formulars; eigene Datei, damit der Start ihn nicht mitlädt (scripts/startcode) */
export function useSelfBilling(data: NewSelfBilling) {
  const navigate = useNavigate();
  const finalize = useServerFn(finalizeSelfBilling);
  const { busy, notice, run } = useAction();
  const requestId = useRef<string | null>(null);
  const [newName, setNewName] = useState<string | null>(null);
  const [newContact, setNewContact] = useState<ContactChoice | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [lines, setLines] = useState(() => [newLine(undefined)]);
  const [fields, setFields] = useState<Fields>({
    contactId: "",
    taxNumber: "",
    smallBusiness: false,
    serviceFrom: "",
    serviceTo: data.today,
    paymentTermDays: "14",
    category: "fremdleistung",
    priceMode: "netto",
    intro: "",
    note: "",
  });
  const set = (patch: Partial<Fields>) => setFields((prev) => ({ ...prev, ...patch }));
  const suppliers = newContact && !data.suppliers.some((s) => s.id === newContact.id) ? [...data.suppliers, newContact] : data.suppliers;
  const supplier = suppliers.find((s) => s.id === fields.contactId);
  const parsed = lines.map((line) => parseLine(fields.smallBusiness ? { ...line, taxRate: 0 } : line));
  const check = useSubmitCheck<string>({ ...selfBillingErrors(fields, supplier, data.today), ...positionenFehler(lines) });

  /** Steuernummer und Kleinunternehmer stehen nicht am Kontakt: aus der letzten Gutschrift an ihn */
  function chooseSupplier(contactId: string) {
    const last = data.taxData[contactId];
    set({ contactId, taxNumber: last?.taxNumber ?? "", smallBusiness: last?.smallBusiness ?? false });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && check.check()) setConfirming(true);
  }

  function save() {
    void run(async () => {
      requestId.current ??= newRequestId();
      const { documentId } = await finalize({
        data: {
          requestId: requestId.current,
          input: {
            contactId: fields.contactId,
            supplierTaxNumber: fields.taxNumber,
            supplierSmallBusiness: fields.smallBusiness,
            serviceFrom: fields.serviceFrom || null,
            serviceTo: fields.serviceTo,
            paymentTermDays: Number(fields.paymentTermDays),
            category: fields.category as ExpenseCategory,
            priceMode: fields.priceMode,
            intro: fields.intro,
            note: fields.note,
            // Felder nur für Rechnungen und Angebote, das Schema ist streng (wie directInput der Auftragsbestätigung)
            lines: parsed.map(
              ({ valid: _valid, kind: _kind, discountError: _error, confirmationPosition: _position, imageSha256: _image, hideImage: _hide, ...line }) => line,
            ),
          },
        },
      });
      await navigate({ to: "/belege/$id", params: { id: documentId } });
    });
  }

  return {
    fields,
    set,
    chooseSupplier,
    suppliers,
    supplier,
    newName,
    setNewName,
    setNewContact,
    lines,
    setLines,
    parsed,
    check,
    submit,
    save,
    busy,
    notice,
    confirming,
    setConfirming,
  };
}

export type SelfBillingForm = ReturnType<typeof useSelfBilling>;
