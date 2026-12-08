import { Field } from "./Field.tsx";

/** Bestellnummer (BT-13), Auftragsnummer (BT-14) und Verwendungszweck (BT-83) einer Rechnung aus dem Fremdsystem (#2554) */
export type ForeignReferences = { buyerOrderReference: string; sellerOrderReference: string; paymentReference: string };

/**
 * Abschnitt „Bankabgleich“ im Formular zum Übernehmen: Die Felder kommen aus der E-Rechnung oder den Angaben der REST-API und
 * bleiben änderbar. Gebucht wird mit ihnen nichts; der Bankabgleich findet die Zahlung darüber (docs/bank.md, Vorschläge).
 */
export function ForeignInvoiceReferences({ value, onChange }: { value: ForeignReferences; onChange: (value: ForeignReferences) => void }) {
  const set = (patch: Partial<ForeignReferences>) => onChange({ ...value, ...patch });
  return (
    <section className="form-section" aria-labelledby="fremdrechnung-abgleich">
      <h2 id="fremdrechnung-abgleich">Bankabgleich</h2>
      <div className="form-grid">
        <Field label="Bestellnummer" hint="Des Kunden oder der Plattform, wie sie ein Zahlungsdienstleister nennt">
          {(control) => <input {...control} value={value.buyerOrderReference} maxLength={100} onChange={(e) => set({ buyerOrderReference: e.target.value })} />}
        </Field>
        <Field label="Auftragsnummer">
          {(control) => (
            <input {...control} value={value.sellerOrderReference} maxLength={100} onChange={(e) => set({ sellerOrderReference: e.target.value })} />
          )}
        </Field>
        <Field label="Verwendungszweck" hint="Mit diesem Text überweist der Kunde; der Bankabgleich sucht ihn im Umsatz">
          {(control) => <input {...control} value={value.paymentReference} maxLength={140} onChange={(e) => set({ paymentReference: e.target.value })} />}
        </Field>
      </div>
    </section>
  );
}
