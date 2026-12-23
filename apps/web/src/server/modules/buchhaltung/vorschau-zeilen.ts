import { wirtschaftsjahrZu, zeilenFuersJournal, type Cents, type PostingLine } from "@haben/core";
import type { Company } from "../stammdaten/index.ts";
import { accountName } from "./journal.ts";
import type { Posting } from "./ledger-typen.ts";

/** Eine Zeile von „So wird gebucht“ */
export interface VorschauZeile {
  account: string;
  name: string;
  debit: Cents;
  credit: Cents;
}

/** Die Zeilen mit den Konten des Buchungsjahrs, wie post() sie ins Journal schreibt (ohne Zeilen ohne Betrag) */
export function vorschauZeilen(firma: Company, datum: string, herkunft: Posting["sourceType"], lines: PostingLine[]): VorschauZeile[] {
  // Buchungsjahr wie in ledger.post: das Wirtschaftsjahr des Tages (#2880)
  const jahr = wirtschaftsjahrZu(datum, { beginnMonat: firma.wirtschaftsjahrBeginn }).jahr;
  return zeilenFuersJournal(firma.kontenrahmen, { jahr, herkunft, ursprungsjahr: null, zeilen: lines })
    .filter((l) => l.debit !== 0 || l.credit !== 0)
    .map((l) => ({ account: l.account, name: accountName(firma.kontenrahmen, l.account), debit: l.debit, credit: l.credit }));
}
