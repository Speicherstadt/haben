import { Rechnungskostenstelle } from "./InvoiceEditorKostenstellen.tsx";
import type { KostenstellenWahlwert } from "./KostenstelleWahl.tsx";

/** KOST1 und KOST2 der ganzen Rechnung (#3806); null = ohne Kostenstelle */
export type ForeignCostCenters = { kost1Id: string | null; kost2Id: string | null };

const FELDER = [
  { dimension: "kost1", feld: "kost1Id" },
  { dimension: "kost2", feld: "kost2Id" },
] as const;

/** „PV_1 Photovoltaik“ für die Rückfrage vor dem Übernehmen, beide Felder mit Komma getrennt; ohne Wahl leer */
export const kostenstellenText = (kostenstellen: readonly KostenstellenWahlwert[], value: ForeignCostCenters): string =>
  FELDER.flatMap(({ feld }) => kostenstellen.filter((k) => k.id === value[feld]).map((k) => `${k.code} ${k.name}`)).join(", ");

/** Abschnitt „Kostenstellen“ im Formular zum Übernehmen; ohne offene Kostenstellen steht er nicht da */
export function ForeignInvoiceCostCenters({
  kostenstellen,
  value,
  onChange,
}: {
  kostenstellen: readonly KostenstellenWahlwert[];
  value: ForeignCostCenters;
  onChange: (value: ForeignCostCenters) => void;
}) {
  if (!kostenstellen.some((k) => !k.archivedAt)) return null;
  return (
    <section className="form-section" aria-labelledby="fremdrechnung-kostenstellen">
      <h3 id="fremdrechnung-kostenstellen">Kostenstellen</h3>
      <p className="field-hint">Gelten für die ganze Rechnung und lassen sich nach dem Übernehmen nicht mehr ändern.</p>
      <div className="form-grid">
        {FELDER.map(({ dimension, feld }) => (
          <Rechnungskostenstelle
            key={dimension}
            kostenstellen={kostenstellen}
            dimension={dimension}
            label={dimension.toUpperCase()}
            value={value[feld] ?? ""}
            onChange={(id) => onChange({ ...value, [feld]: id || null })}
          />
        ))}
      </div>
    </section>
  );
}
