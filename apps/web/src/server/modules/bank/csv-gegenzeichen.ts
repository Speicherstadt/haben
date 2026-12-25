import { type ParsedTransaction, withDedupHashes } from "@haben/import";
import type { Tx } from "../../db/index.ts";
import { knownHashes, UnbekannteCsvError } from "./statement-import.ts";

/*
 * Wer Richtung oder „Vorzeichen umkehren“ erst nach einem Import richtig einstellt, bekäme jeden betroffenen Umsatz ein
 * zweites Mal, mit umgekehrtem Vorzeichen (#521): Das Vorzeichen gehört zum Dubletten-Hash, und importierte Umsätze
 * bleiben stehen. Als UnbekannteCsvError bietet die Seite dafür die Spaltenzuordnung an, in der man es bestätigen kann.
 */

/** Nichts importiert: `anzahl` Umsätze stehen mit umgekehrtem Vorzeichen schon im Konto */
export class UmgekehrteUmsaetzeError extends UnbekannteCsvError {
  constructor(
    filename: string,
    readonly anzahl: number,
  ) {
    const wer = anzahl === 1 ? "1 Umsatz steht" : `${anzahl} Umsätze stehen`;
    super(
      `${filename}: Nichts importiert. ${wer} am selben Tag mit umgekehrtem Vorzeichen schon im Konto und ${anzahl === 1 ? "käme" : "kämen"} sonst doppelt, als Eingang und als Ausgang.`,
    );
  }
}

/**
 * Zählt die eben eingefügten Umsätze, zu denen das Konto schon denselben mit umgekehrtem Vorzeichen hat: selber Tag, Betrag,
 * IBAN und Zweck. Was die Datei selbst in beiden Richtungen enthält, etwa Kauf und Erstattung, zählt nicht: Die
 * umgekehrten stehen hinter den Zeilen der Datei, ihre laufende Nummer beginnt also nach deren eigenen. `vorher` sind
 * die Hashes der Datei, die schon vor dem Import im Konto standen.
 */
export async function umgekehrteUmsaetze(tx: Tx, accountId: string, transactions: ParsedTransaction[], vorher: ReadonlySet<string>): Promise<number> {
  const zeilen = withDedupHashes(transactions);
  const jetzt = await knownHashes(
    tx,
    accountId,
    zeilen.map((t) => t.dedupHash),
  );
  const neu = zeilen.filter((t) => jetzt.has(t.dedupHash) && !vorher.has(t.dedupHash));
  const umgekehrt = withDedupHashes([...zeilen, ...neu.map((t) => ({ ...t, amount: -t.amount }))]).slice(zeilen.length);
  return (
    await knownHashes(
      tx,
      accountId,
      umgekehrt.map((t) => t.dedupHash),
    )
  ).size;
}
