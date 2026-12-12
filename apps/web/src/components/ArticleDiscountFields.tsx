import { useRef } from "react";
import { parseDiscount } from "@haben/core";
import { ContactCombobox, type ContactChoice } from "./ContactCombobox.tsx";
import { Field } from "./Field.tsx";
import { Icon } from "./Icon.tsx";

interface Row {
  key: string;
  contactId: string;
  text: string;
}

export function parseArticleDiscounts(rows: Row[], price: number) {
  const seen = new Set<string>();
  return rows.map(({ contactId, text }, i) => {
    if (!contactId) throw new Error(`Wähle für Rabatt ${i + 1} einen Kunden.`);
    if (seen.has(contactId)) throw new Error("Wähle jeden Kunden nur einmal.");
    seen.add(contactId);
    const discount = parseDiscount(text);
    if (!discount || discount === "ungültig") throw new Error(`Gib für Rabatt ${i + 1} einen Prozentsatz bis 100 % oder einen positiven Betrag ein.`);
    if (discount.kind === "betrag" && discount.value > price) throw new Error(`Rabatt ${i + 1} ist höher als der Einzelpreis.`);
    return { contactId, discount };
  });
}

export function ArticleDiscountFields({ rows, onChange, customers }: { rows: Row[]; onChange: (rows: Row[]) => void; customers: ContactChoice[] }) {
  const nextKey = useRef(0);
  const update = (key: string, patch: Partial<Row>) => onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  return (
    <section className="stack" aria-label="Rabatte je Kunde" style={{ gap: 12 }}>
      <h3 style={{ margin: 0 }}>Rabatte je Kunde</h3>
      <p className="small muted" style={{ margin: 0 }}>
        Gib einen Prozentsatz oder einen Betrag je Einheit ein. Für den Betrag gilt die Preisart des Artikels.
      </p>
      {rows.map((row, i) => (
        <div className="form-row" key={row.key} style={{ display: "flex", flexWrap: "wrap", alignItems: "end", gap: 8 }}>
          <Field label={`Kunde ${i + 1}`} style={{ flex: "2 1 220px" }}>
            {(control) => (
              <ContactCombobox
                {...control}
                rolle="kunde"
                contacts={customers}
                contactId={row.contactId}
                placeholder={row.contactId ? "Kunde nicht mehr aktiv" : "Kunden wählen"}
                onChoose={(contactId) => update(row.key, { contactId })}
              />
            )}
          </Field>
          <Field label={`Rabatt ${i + 1}`} style={{ flex: "1 1 130px" }}>
            {(control) => <input {...control} value={row.text} placeholder="10 % oder 5,00" onChange={(e) => update(row.key, { text: e.target.value })} />}
          </Field>
          <button
            type="button"
            className="btn btn-ghost btn-icon btn-danger"
            aria-label={`Rabatt ${i + 1} entfernen`}
            onClick={() => onChange(rows.filter((r) => r.key !== row.key))}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      ))}
      <div>
        <button type="button" className="btn" onClick={() => onChange([...rows, { key: `neu-${nextKey.current++}`, contactId: "", text: "" }])}>
          <Icon name="plus" size={16} /> Rabatt hinzufügen
        </button>
      </div>
    </section>
  );
}
