import { db } from "../../db/index.ts";
import { ganzPrivat, istEntnahme, type Belegposition } from "../belege/index.ts";
import { prepareCostCenterCodes, type CostCenterCodes } from "../kostenstellen/index.ts";
import { csv, type CsvValue, money } from "./csv.ts";
import type { ArchiveFile } from "./export-zip.ts";

// Positionen der Belege des Jahresarchivs: belege/positionen.csv und der Privatanteil in belege.csv

interface ArchivBeleg {
  id: string;
  documentDate: string | null;
  supplierName: string;
  invoiceNumber: string;
  currency: string;
  privateShare: number;
  /** Abrechnung über einen Zeitraum (#3005): Die Positionen stellen die Kosten auf, gebucht ist die Differenz am Beleg */
  abrechnung: unknown;
}

const HEADER = [
  "Datum",
  "Lieferant",
  "Rechnungsnummer",
  "Position",
  "Gehört zu Position",
  "Kategorie",
  "Eigenes Konto",
  "Beschreibung",
  "Steuersatz %",
  "Netto",
  "Steuer",
  "Währung",
  "Netto in Währung",
  "KOST1",
  "KOST2",
  "Abrechnung",
  "Beleg-ID",
];

/**
 * „Privatanteil %“ der belege.csv. Der Prozentsatz ist nur beim Altbestand gespeichert; seit den Positionen (#1975) ist ein
 * Privatanteil eine Entnahme mit Betrag. Neben betrieblichen Positionen bleibt die Spalte dann leer: Ein gerechneter
 * Prozentsatz könnte vom Betrag abweichen, der steht in positionen.csv.
 */
export function privatanteilSpalte(beleg: Pick<ArchivBeleg, "privateShare">, positionen: readonly Belegposition[]): number | null {
  if (ganzPrivat(positionen)) return 100;
  return positionen.some(istEntnahme) ? null : beleg.privateShare;
}

/** Eine Zeile je Position, in der Reihenfolge der belege.csv; Altbestand ohne gespeicherte Positionen mit einer je Satz */
export async function positionenDatei(
  belege: readonly ArchivBeleg[],
  positionenJe: ReadonlyMap<string, readonly Belegposition[]>,
  betraegeJe: ReadonlyMap<string, readonly { taxRate: number; originalNet: number | null }[]>,
  ownNumbers: ReadonlyMap<string, string>,
): Promise<ArchiveFile> {
  const kostenstellen = await prepareCostCenterCodes(db, [...positionenJe.values()].flat().map(zuordnung), false);
  const rows = belege.flatMap((beleg) => {
    const positionen = positionenJe.get(beleg.id) ?? [];
    return positionen.map((p) =>
      positionRow(beleg, p, {
        inWaehrung: beleg.currency === "EUR" ? null : (p.originalNet ?? nettoLautSatz(p, positionen, betraegeJe.get(beleg.id) ?? [])),
        // parentId ist der Platz in der Liste, die Datei nennt die gespeicherte Nummer
        gehoertZu: p.parentId ? positionen[p.parentId - 1]?.position : null,
        konto: p.ownAccountId ? ownNumbers.get(p.ownAccountId) : null,
        kost: kostenstellen(zuordnung(p), { allowArchived: true }),
      }),
    );
  });
  return { path: "belege/positionen.csv", content: csv(HEADER, rows), compress: true };
}

/**
 * Netto laut Beleg einer Position ohne eigenes: Altbestand nennt es nur am Satz. Teilen sich mehrere Positionen den Satz
 * (Aufteilung aus dem früheren Formular), ist ihr Anteil nicht gespeichert.
 */
function nettoLautSatz(
  { taxRate }: Belegposition,
  positionen: readonly Belegposition[],
  betraege: readonly { taxRate: number; originalNet: number | null }[],
): number | null {
  if (positionen.filter((p) => p.taxRate === taxRate).length > 1) return null;
  return betraege.find((b) => b.taxRate === taxRate)?.originalNet ?? null;
}

const zuordnung = (p: Belegposition) => ({ kost1Id: p.kost1Id ?? null, kost2Id: p.kost2Id ?? null });

interface Zusatz {
  inWaehrung: number | null | undefined;
  gehoertZu: number | null | undefined;
  konto: string | null | undefined;
  kost: CostCenterCodes;
}

function positionRow(beleg: ArchivBeleg, p: Belegposition, { inWaehrung, gehoertZu, konto, kost }: Zusatz): CsvValue[] {
  return [
    beleg.documentDate,
    beleg.supplierName,
    beleg.invoiceNumber,
    p.position,
    gehoertZu,
    p.category,
    konto,
    p.description,
    money(p.taxRate),
    money(p.net),
    money(p.tax),
    beleg.currency,
    money(inWaehrung),
    kost.kost1,
    kost.kost2,
    beleg.abrechnung !== null,
    beleg.id,
  ];
}
