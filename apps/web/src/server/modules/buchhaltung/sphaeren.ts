import { guvArt, resolveOwnAccount, type Kontenrahmen, type PostingLine } from "@haben/core";
import type { Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { loadOwnAccountParents } from "../eigene-konten/index.ts";
import { listCostCenters } from "../kostenstellen/index.ts";
import type { Posting } from "./ledger-typen.ts";

type Herkunft = NonNullable<Posting["sphaeren"]>;

/** Mehrere Eingabepositionen mit denselben Kostenstellen können eine gemeinsame Buchungszeile ergeben. */
function herkunftText(herkunft: Herkunft, kost1Id: string | null, kost2Id: string | null) {
  if (!("positionen" in herkunft)) return herkunft.teil ? `Teil ${herkunft.teil}` : "Direktbuchung";
  const nummern = herkunft.positionen.filter((p) => p.net !== 0 && (p.kost1Id ?? null) === kost1Id && (p.kost2Id ?? null) === kost2Id).map((p) => p.position);
  if (!nummern.length) return "Buchung";
  return nummern.length === 1 ? `Position ${nummern[0]}` : `Positionen ${nummern.join(", ")}`;
}

/** Dieselben Erfolgskonten wie im Sphärenbericht, auch bei eigenen Konten. Die Kennung allein genügt nicht. */
export async function pruefeSphaeren(tx: Tx, rahmen: Kontenrahmen, lines: readonly PostingLine[], herkunft: Herkunft) {
  const eigene = await loadOwnAccountParents(rahmen, tx);
  const stellen = await listCostCenters(tx);
  const kost1 = new Map(stellen.filter((k) => k.dimension === "kost1").map((k) => [k.code, k]));
  for (const line of lines) {
    if (!guvArt(rahmen, resolveOwnAccount(rahmen, line.account, eigene))) continue;
    const stelle = line.kost1 ? kost1.get(line.kost1) : undefined;
    if (stelle?.sphaere) continue;
    const kost2 = stellen.find((k) => k.dimension === "kost2" && k.code === line.kost2);
    const ort = herkunftText(herkunft, stelle?.id ?? null, kost2?.id ?? null);
    const kennung = line.kost1 ? `, KOST1 „${line.kost1}“` : "";
    throw new UserError(`${ort} (Konto ${line.account}${kennung}) ohne Sphäre. Wähle eine KOST1-Kostenstelle mit Sphäre.`);
  }
}
