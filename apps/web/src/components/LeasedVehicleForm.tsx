import { CAR_DRIVES, type CarDrive, formatEuro, type PrivateUseRate } from "@haben/core";
import { useState, type FormEvent } from "react";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";
import { leasedVehicleState, type LeasedVehicleState, type LeasedVehicleValues, readLeasedVehicle } from "./leased-vehicle-form-lesen.ts";

// Schlüssel als Literale: PrivateUseRate trägt die Einheit Basispunkte und taugt deshalb nicht als Schlüssel eines Record
const RATE_LABELS: Record<100 | 50 | 25, string> = { 100: "1 %", 50: "0,5 %", 25: "0,25 %" };

/**
 * Formular für ein gemietetes oder geleastes Fahrzeug (#3085). `locked`: Ein Jahr ist gebucht; Listenpreis, Antrieb,
 * Satz, Umsatzsteuer und Beginn stehen dann fest, das Ende geht nur noch in ein ungebuchtes Jahr.
 */
export function LeasedVehicleForm({
  initial,
  locked,
  kleinunternehmer,
  submitLabel,
  busy,
  onSubmit,
}: {
  initial: LeasedVehicleValues | null;
  locked: boolean;
  /** Als Kleinunternehmer fällt keine Umsatzsteuer an (§ 19 UStG); der Server speichert dann ohne */
  kleinunternehmer: boolean;
  submitLabel: string;
  busy: boolean;
  onSubmit: (values: LeasedVehicleValues) => void;
}) {
  const [v, setV] = useState<LeasedVehicleState>(() => leasedVehicleState(initial));
  const set = (patch: Partial<LeasedVehicleState>) => setV((prev) => ({ ...prev, ...patch }));
  const { suggestion, rate, monthly, errors, values } = readLeasedVehicle(v);
  const { form, error, check } = useSubmitCheck(errors);
  useFokusNachSperre(busy);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!check() || !values) return;
    onSubmit(values);
  }

  return (
    <form ref={form} className="stack" onSubmit={submit} noValidate>
      <fieldset className="stack plain-sections fieldset-plain" disabled={busy}>
        <section className="form-section" aria-labelledby="fahrzeug-angaben">
          <h3 id="fahrzeug-angaben">Fahrzeug</h3>
          <Field label="Bezeichnung" error={error("name")}>
            {(control) => (
              <input
                {...control}
                value={v.name}
                onChange={(e) => set({ name: e.target.value })}
                required
                maxLength={200}
                placeholder="z. B. Leasing Škoda Enyaq, R-AB 123"
              />
            )}
          </Field>
          <div className="form-row cols-2">
            <Field label="Leasing ab" hint="Auch Miete; der erste Monat zählt voll." error={error("leaseStart")}>
              {(control) => <DatumFeld {...control} value={v.leaseStart} onChange={(wert) => set({ leaseStart: wert })} disabled={locked} required />}
            </Field>
            <Field label="Leasing bis" hint="Leer, solange du es nutzt; der letzte Monat zählt voll." error={error("leaseEnd")}>
              {(control) => <DatumFeld {...control} value={v.leaseEnd} onChange={(wert) => set({ leaseEnd: wert })} />}
            </Field>
          </div>
        </section>

        <section className="form-section" aria-labelledby="fahrzeug-privatnutzung">
          <h3 id="fahrzeug-privatnutzung">Privatnutzung</h3>
          <fieldset className="stack fieldset-plain" disabled={locked}>
            <Field
              label="Bruttolistenpreis (€)"
              hint="Inländischer Listenpreis bei Erstzulassung inklusive Sonderausstattung und Umsatzsteuer, nicht die Leasingrate."
              error={error("listPrice")}
            >
              {(control) => <input {...control} inputMode="decimal" value={v.listPrice} onChange={(e) => set({ listPrice: e.target.value })} />}
            </Field>
            <div className="form-row cols-2">
              <Field label="Antrieb">
                {(control) => (
                  <select {...control} value={v.drive} onChange={(e) => set({ drive: e.target.value as CarDrive })}>
                    {Object.entries(CAR_DRIVES).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Satz je Monat">
                {(control) => (
                  <select {...control} value={rate} onChange={(e) => set({ rate: Number(e.target.value) as PrivateUseRate, rateTouched: true })}>
                    {([100, 50, 25] as const).map((r) => (
                      <option key={r} value={r}>
                        {RATE_LABELS[r]}
                        {r === suggestion ? " (Vorschlag)" : ""}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
            {!kleinunternehmer && (
              <label className="checkbox">
                <input type="checkbox" checked={v.vat} onChange={(e) => set({ vat: e.target.checked })} />
                Umsatzsteuer auf die Privatnutzung (volle Vorsteuer aus den Leasingraten)
              </label>
            )}
          </fieldset>
          {monthly && (
            <p className="small muted" style={{ margin: 0 }}>
              Je Monat {formatEuro(monthly.withdrawal)} Entnahme
              {monthly.vat && !kleinunternehmer
                ? `, Umsatzsteuer ${formatEuro(monthly.vat)} auf ${formatEuro(monthly.vatBase)} (1 % des Listenpreises abzüglich 20 %)`
                : ""}
              . Gebucht wird mit „AfA … buchen“ zum Jahresende, die Umsatzsteuer kommt schon vorher in die Voranmeldung.
            </p>
          )}
          <p className="small muted" style={{ margin: 0 }}>
            Hast du die Privatnutzung bisher von Hand gebucht, etwa als Dauerbuchung, stell das ab „Leasing ab“ ein; sonst zählt sie doppelt.
          </p>
        </section>

        <section className="form-section" aria-labelledby="fahrzeug-notiz">
          <h3 id="fahrzeug-notiz">Notiz</h3>
          <Field label="Notiz" hideLabel>
            {(control) => <textarea {...control} value={v.note} onChange={(e) => set({ note: e.target.value })} maxLength={2000} />}
          </Field>
        </section>
      </fieldset>
      <div className="actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
