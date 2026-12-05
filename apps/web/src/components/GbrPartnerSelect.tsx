import { currentYear } from "@haben/core";
import { Link } from "@tanstack/react-router";
import { Field } from "./Field.tsx";

export function GbrPartnerSelect({
  partners,
  value,
  onChange,
  error,
}: {
  partners: readonly { number: number; name: string }[];
  value?: number;
  onChange?: (number: number | undefined) => void;
  error?: string;
}) {
  return (
    <Field
      label="Gesellschafter"
      error={error}
      hint={
        partners.length === 0 && (
          <Link to="/jahreserklaerung/$jahr" params={{ jahr: String(currentYear()) }} hash="feststellung">
            Gesellschafter unter Feststellung erfassen
          </Link>
        )
      }
    >
      {(control) => (
        <select
          {...control}
          name="partnerNumber"
          value={onChange ? (value ?? "") : undefined}
          required
          onChange={onChange && ((e) => onChange(Number(e.target.value) || undefined))}
        >
          <option value="">Bitte wählen</option>
          {partners.map((p) => (
            <option key={p.number} value={p.number}>
              {p.number} · {p.name}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
