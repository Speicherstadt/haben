import { BankKostenstellenWahl } from "../routes/_app/-bank-kostenstellen.tsx";
import type { KostenstellenWahlwert } from "./KostenstelleWahl.tsx";

/** KOST1 und KOST2 der ganzen Rechnung (#3806); null = ohne Kostenstelle */
export type ForeignCostCenters = { kost1Id: string | null; kost2Id: string | null };

const offene = (kostenstellen: readonly KostenstellenWahlwert[]) => kostenstellen.some((k) => !k.archivedAt);

/**
 * „PV_1 Photovoltaik“ für die Rückfrage vor dem Übernehmen, beide Felder mit Komma getrennt. Ohne Wahl „ohne Kostenstelle“, weil
 * sie sich danach nicht ändern lässt; leer, wenn es keine zu wählen gibt.
 */
export function kostenstellenText(kostenstellen: readonly KostenstellenWahlwert[], value: ForeignCostCenters): string {
  const gewaehlt = [value.kost1Id, value.kost2Id].flatMap((id) => kostenstellen.filter((k) => k.id === id).map((k) => `${k.code} ${k.name}`));
  return gewaehlt.join(", ") || (offene(kostenstellen) ? "ohne Kostenstelle" : "");
}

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
  if (!offene(kostenstellen)) return null;
  return (
    <section className="form-section" aria-labelledby="fremdrechnung-kostenstellen">
      <h3 id="fremdrechnung-kostenstellen">Kostenstellen</h3>
      <p className="field-hint">Gelten für die ganze Rechnung und lassen sich nach dem Übernehmen nicht mehr ändern.</p>
      <BankKostenstellenWahl
        kostenstellen={kostenstellen}
        wert={value}
        onChange={(wahl) => onChange({ ...value, ...wahl })}
        // Nur mit eingeschalteten Sphären sagt eine KOST1, wohin sie zählt
        kost1Pflicht={kostenstellen.some((k) => k.sphaerenText)}
      />
    </section>
  );
}
