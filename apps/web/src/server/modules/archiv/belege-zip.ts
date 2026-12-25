import { inArray } from "drizzle-orm";
import type { BelegAuswahl } from "../../../lib/belegliste.ts";
import { db, schema } from "../../db/index.ts";
import { loadFile } from "../../storage.ts";
import { belegtreffer } from "../belege/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { EXTENSIONS } from "./export-paths.ts";
import { type ListenZip, listeAlsZip } from "./listen-zip.ts";

type Beleg = Awaited<ReturnType<typeof belegtreffer>>[number];

/** Netto und Steuer je Beleg; die Liste selbst zeigt und lädt nur das Brutto */
async function betraege(belege: readonly Beleg[]) {
  const { id, net, tax } = schema.documents;
  const ids = belege.map((beleg) => beleg.id);
  const rows = ids.length > 0 ? await db.select({ id, net, tax }).from(schema.documents).where(inArray(id, ids)) : [];
  return new Map(rows.map((row) => [row.id, row]));
}

/** Wie in der Liste der Lieferant, vor dem Auslesen der Dateiname, hier ohne Endung */
const nameVon = ({ supplierName, filename }: Beleg) => supplierName || filename.replace(/\.[^.]+$/, "");

/** Die Belege, die die Liste mit dieser Auswahl zeigt, als ZIP mit den Originaldateien (#4059); Filter und Reihenfolge aus `belegtreffer` */
export async function belegeZip(auswahl: BelegAuswahl, now: Date, grenze?: number): Promise<ListenZip> {
  const { name: firma, kontenrahmen } = await loadCompany();
  const belege = await belegtreffer(auswahl, kontenrahmen);
  const summen = await betraege(belege);
  const eintraege = belege.map((beleg) => ({
    nummer: beleg.invoiceNumber,
    datum: beleg.documentDate,
    name: nameVon(beleg),
    net: summen.get(beleg.id)?.net,
    tax: summen.get(beleg.id)?.tax,
    gross: beleg.gross,
    dateien: async () => [{ endung: EXTENSIONS[beleg.mimeType] ?? "bin", inhalt: new Uint8Array(await loadFile(beleg.sha256)) }],
  }));
  return listeAlsZip(eintraege, { art: "Belege", firma, now, grenze });
}
