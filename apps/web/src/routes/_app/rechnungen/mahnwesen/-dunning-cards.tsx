import {
  DEFAULT_INTEREST_MARKUP,
  DUNNING_LEVELS,
  formatEuro,
  formatHundredths,
  type BasisPoints,
  type CustomerType,
  type DunningAmounts,
  type DunningLevel,
} from "@haben/core";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { Accordion, useAbschnitteHalten } from "../../../../components/Accordion.tsx";
import { DatumFeld } from "../../../../components/DatumFeld.tsx";
import { EditorHeaderGrid } from "../../../../components/EditorHeaderGrid.tsx";
import { Field } from "../../../../components/Field.tsx";
import { EinklappAbschnitt } from "../../../../components/firma/EinklappAbschnitt.tsx";
import { FormattedTextarea } from "../../../../components/FormattedTextarea.tsx";
import { PlaceholderField } from "../../../../components/PlaceholderField.tsx";
import { Select, type SelectOption } from "../../../../components/Select.tsx";
import { formatDate } from "../../../../lib/format.ts";
import type { DunningDraft, DunningForm } from "./-dunning-form.ts";
import { tageText } from "./-mahnung-texte.ts";

/*
 * Karten des Mahnungseditors nach dem Muster der Beleg-Editoren (DESIGN.md, #355): Mahndaten mit Stufe und Frist, Forderung
 * in der Folge des Blatts (Einleitung, Beträge, Schluss), darunter eingeklappt Verzugszinsen und Verzugspauschale
 */

type CardProps = { draft: DunningDraft; form: DunningForm };

/** Was „erstellen“ bewirkt; steht in der Karte „Forderung“, der Knopf zeigt per `aria-describedby` darauf */
export const CREATE_HINT = "Haben speichert die Mahnung als PDF. Danach lässt sie sich nicht mehr ändern.";
export const CREATE_HINT_ID = "mahnung-erstellen-hinweis";

/** Basispunkte als Prozent: 127 → „1,27 %“ */
const percent = (basisPoints: BasisPoints) => `${formatHundredths(basisPoints)} %`;

/** Alle Stufen; was vor der nächsten liegt, bleibt ausgegraut mit Grund sichtbar (DESIGN.md, Felder) */
export const levelOptions = (next: DunningLevel, reason: string | null): SelectOption[] =>
  ([1, 2, 3] as const).map((level) => ({
    value: String(level),
    label: DUNNING_LEVELS[level].label,
    ...(level < next ? { disabledReason: reason } : {}),
  }));

/** Verzugszinsen nach Kundenart, der Satz als zweite Zeile */
export function interestOptions(baseRate: BasisPoints | null): SelectOption[] {
  const option = (value: CustomerType, label: string): SelectOption => ({
    value,
    label,
    ...(baseRate === null
      ? {}
      : {
          description: `${percent(baseRate + DEFAULT_INTEREST_MARKUP[value])} im Jahr, Basiszinssatz plus ${DEFAULT_INTEREST_MARKUP[value] / 100} Prozentpunkte`,
        }),
  });
  return [{ value: "", label: "Keine" }, option("geschaeftskunde", "Geschäftskunde"), option("verbraucher", "Verbraucher")];
}

/** Auskunft hinter dem Titel des eingeklappten Abschnitts */
export function extrasSummary(interest: CustomerType | "", amounts: Pick<DunningAmounts, "interest" | "flatFee">): string {
  const parts = [...(interest ? [`Zinsen ${formatEuro(amounts.interest)}`] : []), ...(amounts.flatFee > 0 ? [`Pauschale ${formatEuro(amounts.flatFee)}`] : [])];
  return parts.join(", ") || "keine";
}

export function DunningDataCard({ draft, form }: CardProps) {
  const { invoice } = draft;
  return (
    <section className="card stack dunning-card" aria-labelledby="mahndaten">
      <h2 id="mahndaten">Mahndaten</h2>
      <p className="small muted">
        Rechnung {invoice.number} an {invoice.customer} vom {formatDate(invoice.issueDate)}, fällig seit {formatDate(invoice.dueDate)}, offen{" "}
        {formatEuro(invoice.open)}.
      </p>
      <EditorHeaderGrid>
        <Field className="ek-halb" label="Stufe">
          {(control) => (
            <Select
              {...control}
              value={String(form.level)}
              options={levelOptions(draft.level, draft.earlierLevelReason)}
              onChange={(value) => form.chooseLevel(Number(value) as DunningLevel)}
            />
          )}
        </Field>
        <Field className="ek-halb" label="Neue Zahlungsfrist" error={form.error("dueDate")}>
          {(control) => <DatumFeld {...control} value={form.dueDate} onChange={form.setDueDate} required />}
        </Field>
      </EditorHeaderGrid>
    </section>
  );
}

export function ClaimCard({ form }: Pick<CardProps, "form">) {
  const { amounts, error, placeholders } = form;
  return (
    <section className="card stack dunning-card" aria-labelledby="forderung">
      <h2 id="forderung">Forderung</h2>
      <PlaceholderField label="Einleitung" placeholders={placeholders} value={form.intro} error={error("intro")}>
        {(control) => <FormattedTextarea {...control} value={form.intro} onChange={(e) => form.setIntro(e.target.value)} maxLength={2000} rows={4} />}
      </PlaceholderField>
      <EditorHeaderGrid>
        <Field className="ek-halb" label="Mahngebühr (€)" error={error("fee")}>
          {(control) => <input {...control} inputMode="decimal" value={form.fee} placeholder="0,00" onChange={(e) => form.setFee(e.target.value)} />}
        </Field>
      </EditorHeaderGrid>
      <ClaimTotals amounts={amounts} />
      <PlaceholderField label="Schluss" placeholders={placeholders} value={form.closing}>
        {(control) => <FormattedTextarea {...control} value={form.closing} onChange={(e) => form.setClosing(e.target.value)} maxLength={2000} rows={3} />}
      </PlaceholderField>
      <p id={CREATE_HINT_ID} className="small muted">
        {CREATE_HINT}
      </p>
      {amounts.total > amounts.open && (
        <p className="small muted">
          Gebühren und Zinsen sind keine Rechnung: Zahlt der Kunde sie, ordnest du den Mehrbetrag im Bankabgleich „Mahngebühren und Verzugszinsen“ zu.
        </p>
      )}
    </section>
  );
}

/**
 * Forderung in der Tabelle der Beleg-Editoren (`summen-tabelle`). `Summen` aus dem Rechnungseditor passt nicht: Es kennt
 * Netto, Umsatzsteuer und Gesamtrabatt, hier stehen offener Betrag, Gebühr, Pauschale und Zinsen ohne Umsatzsteuer.
 */
export function ClaimTotals({ amounts }: { amounts: DunningAmounts }) {
  const rows: [string, number][] = [
    ["Offener Rechnungsbetrag", amounts.open],
    ...(amounts.fee > 0 ? [["Mahngebühr", amounts.fee] as [string, number]] : []),
    ...(amounts.flatFee > 0 ? [["Verzugspauschale", amounts.flatFee] as [string, number]] : []),
    ...(amounts.interest > 0 ? [[`Zinsen ${percent(amounts.interestRate)} für ${tageText(amounts.interestDays)}`, amounts.interest] as [string, number]] : []),
  ];
  return (
    <table className="summen-tabelle">
      <tbody>
        {rows.map(([name, amount]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td className="num">{formatEuro(amount)}</td>
          </tr>
        ))}
        <tr className="summen-gesamt">
          <th scope="row">Zu zahlen</th>
          <td className="num">{formatEuro(amounts.total)}</td>
        </tr>
      </tbody>
    </table>
  );
}

const EXTRAS_ID = { extras: "mahnung-verzug" };

/** Selten gebraucht, deshalb eingeklappt: Verzugszinsen und Verzugspauschale; der Stand steht hinter dem Titel */
export function ExtrasCard({ draft, form }: CardProps) {
  const [open, setOpen] = useState(false);
  const { abschnitt, nachlauf } = useAbschnitteHalten(() => ({ offen: open, onOffen: setOpen }), EXTRAS_ID);
  const flatFeeHint = useId();
  return (
    <Accordion style={nachlauf ? { marginBottom: nachlauf } : undefined}>
      <EinklappAbschnitt titel="Verzugszinsen und Verzugspauschale" kurz={extrasSummary(form.interest, form.amounts)} ebene={2} {...abschnitt("extras")}>
        <EditorHeaderGrid>
          <Field
            className="ek-halb"
            label="Verzugszinsen"
            hint={
              draft.baseRate === null ? (
                <>
                  Für Zinsen den Basiszinssatz in den{" "}
                  <Link to="/einstellungen" search={{ bereich: "firma" }} hash="company-dunning">
                    Einstellungen
                  </Link>{" "}
                  eintragen.
                </>
              ) : (
                `Basiszinssatz ${percent(draft.baseRate)}`
              )
            }
          >
            {(control) => (
              <Select
                {...control}
                value={form.interest}
                options={interestOptions(draft.baseRate)}
                onChange={(value) => form.setInterest(value as CustomerType | "")}
                disabled={draft.baseRate === null}
              />
            )}
          </Field>
        </EditorHeaderGrid>
        <div className="checkbox-hinted">
          <label className="checkbox">
            <input type="checkbox" checked={form.flatFee} aria-describedby={flatFeeHint} onChange={(e) => form.setFlatFee(e.target.checked)} />
            Verzugspauschale 40 €
          </label>
          <span id={flatFeeHint} className="field-hint">
            Nur bei Geschäftskunden (§ 288 Abs. 5 BGB). Von Mahngebühr und Pauschale zählt nur der höhere Betrag.
          </span>
        </div>
      </EinklappAbschnitt>
    </Accordion>
  );
}
