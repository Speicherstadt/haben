import { allocateSplitTax, formatDecimal, formatEuro, parseEuro, PRIVATENTNAHME, type Cents, type ExpenseCategory } from "@haben/core";
import type { BetragsSatz } from "../lib/betragszeile.ts";
import { CategoryCombobox } from "./CategoryCombobox.tsx";
import { EigenesKontoWahl, passendesKonto, type OwnAccountChoice } from "./EigenesKontoWahl.tsx";
import { Field } from "./Field.tsx";
import { Icon } from "./Icon.tsx";

/*
 * Aufteilung eines Belegs auf mehrere Kategorien (#271): Zeilen mit Kategorie, Steuersatz und Netto. Die Vorsteuer je
 * Zeile verteilt Haben aus der Vorsteuer des Satzes (wie beim Speichern, allocateSplitTax); die Summen je Satz werden
 * laufend gegen die Beträge des Belegs geprüft.
 */

type Rate = BetragsSatz;

/** Höchstzahl der Zeilen, wie `splits` in server/modules/belege/documents.ts */
const MAX_ZEILEN = 50;

export interface SplitRowState {
  key: number;
  category: ExpenseCategory | "";
  taxRate: Rate;
  net: string;
  /** Eigenes Sachkonto der Zeile (#270); leer = das Konto der Kategorie */
  ownAccountId: string;
  /** Beschreibung der Position, etwa aus Auslesung oder E-Rechnung (#1975); das Formular zeigt sie nicht, trägt sie aber mit */
  description: string;
  /**
   * Nur an einer gespeicherten Entnahme: ihre Steuer, wie Haben sie gespeichert hat (Anteil an der Steuer, #1975), mit Satz,
   * Netto und Steuer des Satzes von damals. Bleibt das alles und die Kategorie, geht sie beim Speichern mit; sonst verteilt
   * Haben nach Netto, etwa nach einer korrigierten Steuer laut Rechnung.
   */
  gespeichert?: { taxRate: Rate; net: Cents | null; tax: Cents; satzSteuer: Cents };
}

let nextSplitKey = 1;

export function splitRow(
  category: ExpenseCategory | "",
  taxRate: Rate,
  net: string,
  ownAccountId = "",
  description = "",
  tax: Cents | null = null,
  /** Steuer des Satzes am Beleg beim Laden; ohne sie geht die Steuer der Entnahme nicht mit */
  satzSteuer: Cents | null = null,
): SplitRowState {
  const gespeichert =
    category === PRIVATENTNAHME && tax !== null && satzSteuer !== null ? { gespeichert: { taxRate, net: parseEuro(net || "0"), tax, satzSteuer } } : {};
  return { key: nextSplitKey++, category, taxRate, net, ownAccountId, description, ...gespeichert };
}

/** Die gespeicherte Steuer einer Entnahme, solange Kategorie, Satz, Netto und Steuer des Satzes unverändert sind; sonst null */
function gespeicherteSteuer(row: SplitRowState, saetze: readonly { taxRate: number; tax: number | null }[]): Cents | null {
  const g = row.gespeichert;
  // Verglichen wird der Betrag, nicht die Schreibweise: „2,5“ ist dasselbe Netto wie „2,50“
  if (!g || g.net === null || row.category !== PRIVATENTNAHME || row.taxRate !== g.taxRate || parseEuro(row.net || "0") !== g.net) return null;
  return saetze.find((satz) => satz.taxRate === g.taxRate)?.tax === g.satzSteuer ? g.tax : null;
}

/**
 * Eingegebene Zeilen als Daten; null, wenn eine Zeile noch keine Kategorie oder kein lesbares Netto hat. `saetze` sind die
 * Beträge des Belegs je Satz, wie sie gerade im Formular stehen (gespeicherteSteuer).
 */
export function parseSplitRows(
  rows: SplitRowState[],
  saetze: readonly { taxRate: number; tax: number | null }[] = [],
): { category: ExpenseCategory; taxRate: Rate; net: number; ownAccountId: string | null; description: string; tax: Cents | null }[] | null {
  const parsed = rows.map((row) => ({
    category: row.category,
    taxRate: row.taxRate,
    net: parseEuro(row.net || "0"),
    ownAccountId: row.ownAccountId || null,
    description: row.description,
    tax: gespeicherteSteuer(row, saetze),
  }));
  if (parsed.some((p) => p.category === "" || p.net === null)) return null;
  return parsed.map((p) => ({
    category: p.category as ExpenseCategory,
    taxRate: p.taxRate,
    net: p.net!,
    ownAccountId: p.ownAccountId,
    description: p.description,
    tax: p.tax,
  }));
}

const percent = (rate: number) => `${rate / 100} %`;

export function DocumentSplits({
  rows,
  amounts,
  categories,
  ownAccounts = [],
  disabled,
  onChange,
  onDissolve,
  taxLabel = "Vorsteuer",
  error = () => undefined,
}: {
  rows: SplitRowState[];
  /** Beträge des Belegs je Satz in Euro; null, solange ein Betrag oben nicht lesbar ist */
  amounts: { taxRate: Rate; net: number; tax: number }[] | null;
  categories: { value: string; label: string }[];
  /** Eigene Sachkonten (#270), je Zeile zur Kategorie wählbar */
  ownAccounts?: OwnAccountChoice[];
  /** Gebucht oder während der Auslesung: nur ansehen */
  disabled: boolean;
  onChange: (rows: SplitRowState[]) => void;
  /** Aufteilung aufheben: wieder eine Kategorie für den ganzen Beleg */
  onDissolve: () => void;
  /** Fehler je Zeile aus der Prüfung beim Buchen (useSubmitCheck), erst danach zu sehen */
  error?: (feld: "kategorie" | "netto", key: number) => string | undefined;
  /** Steuer je Zeile: Vorsteuer, ohne Abzug Umsatzsteuer (#978), bei § 13b (#508) die selbst geschuldete Steuer */
  taxLabel?: string;
}) {
  const lines = parseSplitRows(rows, amounts ?? []);
  // Wie beim Speichern: eine gespeicherte Entnahme behält ihre Steuer (gespeicherteSteuer)
  const allocated =
    lines && amounts
      ? allocateSplitTax(
          lines.map(({ tax, ...line }) => (tax === null ? line : { ...line, tax })),
          amounts,
        )
      : null;
  // Anlagegüter werden über das Anlagenverzeichnis abgeschrieben und lassen sich nicht aufteilen
  const options = categories.filter((c) => c.value !== "anlage");

  const update = (key: number, patch: Partial<SplitRowState>) => onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  return (
    <fieldset className="card" style={{ margin: 0 }} disabled={disabled} aria-describedby="split-hint">
      <legend style={{ fontWeight: 600, fontSize: 16, padding: 0, marginBottom: 4 }}>Aufteilung auf Kategorien</legend>
      <p id="split-hint" className="small muted" style={{ margin: 0 }}>
        Netto je Zeile; zusammen ergibt jeder Steuersatz das Netto des Belegs. Die {taxLabel} verteilt Haben anteilig, den Rundungscent bekommt die größte
        Zeile.
      </p>
      {rows.map((row, index) => (
        <SplitZeile
          key={row.key}
          row={row}
          index={index}
          categories={options}
          ownAccounts={ownAccounts}
          tax={allocated ? allocated[index]!.tax : null}
          taxLabel={taxLabel}
          error={error}
          update={(patch) => update(row.key, patch)}
          // Eine Aufteilung braucht zwei Zeilen: An ihnen fehlt „Entfernen“ (DESIGN.md, Gesperrte Knöpfe)
          remove={rows.length > 2 ? () => onChange(rows.filter((r) => r.key !== row.key)) : null}
        />
      ))}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        {/* Bei der Höchstzahl steht die Grenze an der Stelle des Knopfs (DESIGN.md, Gesperrte Knöpfe) */}
        {rows.length < MAX_ZEILEN ? (
          <button type="button" className="btn btn-dashed" onClick={() => onChange([...rows, splitRow("", rows.at(-1)?.taxRate ?? 1900, "")])}>
            + Zeile
          </button>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>
            Höchstens {MAX_ZEILEN} Zeilen.
          </p>
        )}
        <button type="button" className="btn" onClick={onDissolve}>
          Aufteilung aufheben
        </button>
      </div>
      <SummenJeSatz rows={rows} amounts={amounts} />
    </fieldset>
  );
}

/** Summe der Zeilen je Satz gegen das Netto des Belegs, mit dem Rest, der noch zu verteilen ist */
function SummenJeSatz({ rows, amounts }: { rows: SplitRowState[]; amounts: { taxRate: Rate; net: number }[] | null }) {
  const parsed = rows.map((row) => parseEuro(row.net || "0"));
  const rates = [...new Set([...(amounts ?? []).map((a) => a.taxRate), ...rows.map((r) => r.taxRate)])].sort((a, b) => b - a);
  return (
    <ul className="small" aria-live="polite" style={{ margin: 0, paddingLeft: 20 }}>
      {rates.map((rate) => {
        const target = amounts?.find((a) => a.taxRate === rate)?.net ?? 0;
        const sum = rows.reduce((s, row, i) => (row.taxRate === rate ? s + (parsed[i] ?? 0) : s), 0);
        const rest = target - sum;
        return (
          <li key={rate}>
            {percent(rate)}: Zeilen {formatEuro(sum)} von {formatEuro(target)} netto
            {amounts === null ? "" : rest === 0 ? " · stimmt" : rest > 0 ? ` · noch ${formatEuro(rest)} zu verteilen` : ` · ${formatEuro(-rest)} zu viel`}
          </li>
        );
      })}
    </ul>
  );
}

/** Eine Zeile der Aufteilung: Kategorie, Satz, Netto mit der anteiligen Steuer, Entfernen und das eigene Sachkonto */
function SplitZeile({
  row,
  index,
  categories,
  ownAccounts,
  tax,
  taxLabel,
  error,
  update,
  remove,
}: {
  row: SplitRowState;
  index: number;
  categories: { value: string; label: string }[];
  ownAccounts: OwnAccountChoice[];
  /** Anteilige Steuer der Zeile; null, solange eine Zeile oder ein Betrag des Belegs nicht lesbar ist */
  tax: number | null;
  taxLabel: string;
  error: (feld: "kategorie" | "netto", key: number) => string | undefined;
  update: (patch: Partial<SplitRowState>) => void;
  /** null: Die Zeile lässt sich nicht entfernen, der Knopf fehlt */
  remove: (() => void) | null;
}) {
  return (
    <div className="document-split-row">
      <Field label={`Kategorie Zeile ${index + 1}`} error={error("kategorie", row.key)}>
        {(control) => (
          <CategoryCombobox
            {...control}
            categories={categories}
            value={row.category}
            onChoose={(next) =>
              update({
                category: next as ExpenseCategory | "",
                ownAccountId: passendesKonto(ownAccounts, next, row.ownAccountId),
              })
            }
          />
        )}
      </Field>
      <Field label="Satz">
        {(control) => (
          <select {...control} value={row.taxRate} onChange={(e) => update({ taxRate: Number(e.target.value) as Rate })}>
            <option value={1900}>19 %</option>
            <option value={700}>7 %</option>
            <option value={0}>0 %</option>
          </select>
        )}
      </Field>
      <Field label="Netto" hint={`${taxLabel} ${tax === null ? "–" : formatDecimal(tax)}`} error={error("netto", row.key)}>
        {(control) => (
          <input {...control} className="amount" inputMode="decimal" value={row.net} placeholder="0,00" onChange={(e) => update({ net: e.target.value })} />
        )}
      </Field>
      {remove && (
        <button type="button" className="btn btn-ghost btn-icon btn-danger" aria-label={`Zeile ${index + 1} der Aufteilung entfernen`} onClick={remove}>
          <Icon name="close" size={16} />
        </button>
      )}
      <EigenesKontoWahl
        accounts={ownAccounts}
        category={row.category}
        value={row.ownAccountId}
        onChange={(ownAccountId) => update({ ownAccountId })}
        style={{ gridColumn: "1 / -1" }}
      />
    </div>
  );
}
