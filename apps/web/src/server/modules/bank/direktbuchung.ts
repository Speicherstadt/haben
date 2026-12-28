import {
  ACCOUNTS,
  type Cents,
  directPosting,
  type DirectBooking,
  type Kontenrahmen,
  type PostingLine,
  type Rechtsform,
  zinsPrivatElternDerBuchung,
} from "@haben/core";
import type { Tx } from "../../db/index.ts";
import { loadOwnAccount, ownAccountAssignmentProblem } from "../eigene-konten/index.ts";
import { BankError } from "./bank-error.ts";

/** Buchung ohne Beleg und ohne Kategorie; ein eigenes Zins- oder Privatkonto (#3593) steht statt des eingebauten Gegenkontos in der Zeile */
export async function direktbuchung(
  tx: Tx,
  { kontenrahmen, rechtsform }: { kontenrahmen: Kontenrahmen; rechtsform: Rechtsform },
  kind: DirectBooking,
  amount: Cents,
  ownAccountId: string | null | undefined,
): Promise<{ lines: PostingLine[]; target: { ownAccountId?: string } }> {
  const lines = directPosting(kind, amount, kontenrahmen, rechtsform);
  if (!ownAccountId) return { lines, target: {} };
  const eltern = zinsPrivatElternDerBuchung(kind, amount, rechtsform);
  if (!eltern) throw new BankError("Für diese Buchungsart gibt es kein eigenes Konto.");
  const problem = await ownAccountAssignmentProblem(tx, ownAccountId, eltern);
  if (problem) throw new BankError(problem);
  const { account } = (await loadOwnAccount(tx, ownAccountId))!;
  const bank = ACCOUNTS[kontenrahmen].bank;
  return { lines: lines.map((line) => (line.account === bank ? line : { ...line, account })), target: { ownAccountId } };
}
