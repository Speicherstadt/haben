import type { ParsedTransaction } from "@haben/import";
import { formatDate } from "../../../lib/format.ts";
import type { Tx } from "../../db/index.ts";
import { letzterEintragVonHand } from "./datei-von-hand.ts";
import { eventKey, storeBatch, type StoreBatchInput } from "./import-batch.ts";
import { paypalDateiabgleich } from "./paypal-dateiabgleich.ts";

export interface NachgeholteBankgutschriften {
  uebernommen: number;
  /** Standen schon im Konto, aus einer Datei oder einem Abruf */
  vorhanden: number;
  warnings: string[];
}

/** Bis zum letzten Eintrag von Hand gelten die Einträge, wie bei Datei und Abruf (#1867); ihnen fehlt die Kennung von PayPal */
function vonHandText(anzahl: number, letzterEintrag: string) {
  const was = `${anzahl} Bankgutschrift${anzahl === 1 ? "" : "en"}`;
  return `${was} bis ${formatDate(letzterEintrag)} ausgelassen: Bis zu diesem Tag hast du Umsätze von Hand eingetragen, und die gelten.`;
}

/** Auszug und Lieferung mit nur diesen Umsätzen */
function beschraenkt({ statement, batch, eventOf }: StoreBatchInput, rows: ParsedTransaction[]) {
  const ereignisse = new Set(rows.map(eventOf));
  const tage = rows.map((row) => row.bookingDate).sort();
  return {
    statement: { ...statement, transactions: rows, periodFrom: tage[0], periodTo: tage.at(-1) },
    batch: { ...batch, movements: batch.movements.filter((m) => ereignisse.has(eventKey(m))) },
  };
}

/**
 * Bankgutschriften eines Zeitraums auch vor dem Stichtag des PayPal-Kontos übernehmen (#2504). Der Stichtag schützt vor doppelten
 * Umsätzen aus der Zeit der Dateien; hier entscheidet stattdessen die Kennung: Gibt es im Konto schon einen Umsatz mit gleichem
 * Transaktionscode und Betrag, bleibt die Gutschrift weg, ohne Dublettenprüfung. Fehlt keine, entsteht auch kein Import.
 * Der Aufrufer hält die Sperre des Kontos, damit zwischen Abgleich und Speichern nichts dazukommt.
 */
export async function bankgutschriftenSpeichern(tx: Tx, input: StoreBatchInput, kontoId: string): Promise<NachgeholteBankgutschriften> {
  const { transactions } = input.statement;
  const schonDa = await paypalDateiabgleich(tx, kontoId, transactions, "alle");
  const fehlend = transactions.filter((row) => !schonDa.has(row));
  const letzterEintrag = await letzterEintragVonHand(tx, kontoId);
  const vonHand = letzterEintrag ? fehlend.filter((row) => row.bookingDate <= letzterEintrag) : [];
  const neu = fehlend.filter((row) => !vonHand.includes(row));
  const ergebnis = {
    uebernommen: 0,
    vorhanden: schonDa.size,
    warnings: letzterEintrag && vonHand.length > 0 ? [vonHandText(vonHand.length, letzterEintrag)] : [],
  };
  if (neu.length === 0) return ergebnis;
  const { added, warnings } = await storeBatch(tx, { ...input, ...beschraenkt(input, neu), nachholen: "bankgutschriften" }, kontoId);
  return { ...ergebnis, uebernommen: added, warnings: [...warnings, ...ergebnis.warnings] };
}
