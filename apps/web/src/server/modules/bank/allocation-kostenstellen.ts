// Kostenstellen und Sphäre einer Direktbuchung im Bankabgleich

import { direktKostenstelleWaehlbar, direktMitKostenstelle } from "@haben/core";
import type { Tx } from "../../db/index.ts";
import type { openBooks } from "../buchhaltung/index.ts";
import { loadCostCenterCodes, ohneSphaere, SPHAERE_ANLEGEN } from "../kostenstellen/index.ts";
import { BankError } from "./bank-error.ts";
import type { LockedTransaction } from "./payment-booking.ts";

interface Teil {
  kind: string;
  kost1Id?: string | null | undefined;
  kost2Id?: string | null | undefined;
}

/** Kennungen für die Zeilen einer Direktbuchung außer dem Geldkonto: gewählt oder als Vorgabe am Konto */
export async function buchungsKostenstellen(tx: Tx, bank: LockedTransaction, { kind, kost1Id, kost2Id }: Teil) {
  // Beim Darlehen gilt die Vorgabe des Darlehens statt der des Kontos (darlehenBuchung, #3672)
  if (kind === "darlehen") return undefined;
  if (!direktKostenstelleWaehlbar(kind)) {
    if (kost1Id || kost2Id)
      throw new BankError("Kostenstellen sind hier nur für direkt gebuchte Einnahmen, Ausgaben, Privateinlagen und Privatentnahmen möglich.");
    return undefined;
  }
  const auswahl = await loadCostCenterCodes(tx, { kost1Id, kost2Id });
  // Die Vorgabe des Kontos ist für Erträge und Aufwendungen gedacht, nicht für Privates (#4523)
  const mitVorgabe = direktMitKostenstelle(kind);
  const kost1 = kost1Id === undefined && mitVorgabe ? bank.standardKost1 : auswahl.kost1;
  const kost2 = kost2Id === undefined && mitVorgabe ? bank.standardKost2 : auswahl.kost2;
  return kost1 || kost2 ? { kost1, kost2 } : undefined;
}

/** Direkt gebuchter Aufwand und Ertrag braucht eine Sphäre (#3325), gewählt oder als Vorgabe am Konto */
export async function pruefeSphaere(tx: Tx, company: Awaited<ReturnType<typeof openBooks>>, bank: LockedTransaction, { kind, kost1Id }: Teil, teil?: number) {
  if (!direktMitKostenstelle(kind)) return;
  const ort = `${teil ? `Teil ${teil}: ` : ""}${kind === "gebuehren" ? "Gebühr" : "Direktbuchung"}`;
  const problem = await ohneSphaere(tx, company, [{ ort, kost1Id: kost1Id === undefined ? bank.standardKost1Id : kost1Id }]);
  if (problem) throw new BankError(`${problem}. Wähle eine KOST1 mit Sphäre oder hinterlege sie am Bankkonto unter „Name und Zweck“. ${SPHAERE_ANLEGEN}.`);
}
