import { germanDay, tageBis } from "@haben/core";
import { and, eq, inArray, isNotNull, ne, or } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { ersterFehlversuch } from "../abrufprotokoll/index.ts";
import { kontenOhneAbruf } from "./konto-stilllegen.ts";

/*
 * Was am Kontoabruf auf die Person wartet, für Fristen und Erinnerungsmail (#4221): Zustimmungen bei Enable Banking mit ihrem
 * Ablauf und Abrufe, die stocken. Nur Bank, Tag und Grund: Der Fehlertext der Bank bleibt an der Verbindung und im Abrufprotokoll.
 * Verbindungen, deren Konten alle stillgelegt oder ausgeschlossen sind, ruft Haben nicht ab und fehlen deshalb.
 */

/** So viele Tage scheitert ein Abruf, bis er als stockend gilt: Ein einzelner Fehlversuch erledigt sich meist am nächsten Tag */
const STOCKT_NACH_TAGEN = 2;

const mitAbruf = <T extends { accounts: { bankAccountId: string }[] }>(verbindungen: T[], ohneAbruf: ReadonlySet<string>): T[] =>
  verbindungen.map((v) => ({ ...v, accounts: v.accounts.filter((a) => !ohneAbruf.has(a.bankAccountId)) })).filter((v) => v.accounts.length > 0);

/** Zustimmungen bei Enable Banking, die bis zum Tag `bis` ablaufen oder schon abgelaufen sind, mit dem deutschen Tag des Ablaufs */
export async function freigabenBis(bis: string): Promise<{ id: string; bank: string; tag: string }[]> {
  const c = schema.bankConnections;
  const rows = await db
    .select({ id: c.id, bank: c.aspspName, validUntil: c.validUntil, accounts: c.accounts })
    .from(c)
    .where(and(inArray(c.status, ["aktiv", "abgelaufen"]), isNotNull(c.validUntil)));
  return mitAbruf(rows, await kontenOhneAbruf())
    .map(({ id, bank, validUntil }) => ({ id, bank, tag: germanDay(validUntil!) }))
    .filter(({ tag }) => tag <= bis);
}

export interface StockenderAbruf {
  /** Je Störung gleich, nach einem gelungenen Abruf ein anderer */
  schluessel: string;
  bank: string;
  /** „tan“: Die Bank wartet auf eine Freigabe; „abgelaufen“: Sie nimmt die Zustimmung vor deren Ablauf nicht mehr an */
  grund: "tan" | "abgelaufen" | "fehler";
  /** Deutscher Tag des ersten Fehlversuchs */
  seit: string;
}

/** Verbindungen, deren letzter Abruf nicht oder nicht für alle Konten gelang. Eine abgelaufene Zustimmung steht schon als Frist da */
async function gescheiterteVerbindungen(today: string) {
  const { bankConnections: eb, fintsConnections: fints, vividConnections: vivid } = schema;
  const [zustimmungen, fintsRows, vividRows] = await Promise.all([
    db
      .select({ id: eb.id, bank: eb.aspspName, status: eb.status, accounts: eb.accounts, validUntil: eb.validUntil })
      .from(eb)
      .where(or(eq(eb.status, "abgelaufen"), and(eq(eb.status, "aktiv"), isNotNull(eb.lastError)))),
    db
      .select({ id: fints.id, bank: fints.bankName, status: fints.status, accounts: fints.accounts })
      .from(fints)
      .where(or(ne(fints.status, "aktiv"), isNotNull(fints.lastError))),
    db
      .select({ id: vivid.id, status: vivid.status, accounts: vivid.accounts })
      .from(vivid)
      .where(or(ne(vivid.status, "aktiv"), isNotNull(vivid.lastError))),
  ]);
  const gueltig = zustimmungen.filter((z) => !z.validUntil || germanDay(z.validUntil) >= today);
  const alle = [...gueltig, ...fintsRows, ...vividRows.map((v) => ({ ...v, bank: "Vivid" }))];
  return mitAbruf(alle, await kontenOhneAbruf());
}

/**
 * Kontoabrufe über Enable Banking, FinTS und Vivid, die seit zwei Tagen scheitern oder auf eine TAN warten. Es zählt der erste
 * Fehlversuch seit dem letzten gelungenen Abruf eines Kontos: Lehnt die Bank den Zugang ab, versucht Haben es danach nicht weiter.
 */
export async function stockendeAbrufe(today: string): Promise<StockenderAbruf[]> {
  const ergebnis: StockenderAbruf[] = [];
  for (const { id, bank, status, accounts } of await gescheiterteVerbindungen(today)) {
    const grund = status === "tan" || status === "abgelaufen" ? status : "fehler";
    const versuche = await Promise.all(accounts.map((a) => ersterFehlversuch(id, a.bankAccountId)));
    const jeLauf = new Map(versuche.flatMap((v) => (v ? [[v.id, v] as const] : [])));
    const laeufe = [...jeLauf.values()].sort((a, b) => a.id - b.id);
    // Eine TAN oder neue Zustimmung braucht die ganze Verbindung: eine Zeile, auch wenn ein Konto schon länger stockt
    for (const lauf of grund === "fehler" ? laeufe : laeufe.slice(-1)) {
      const seit = germanDay(lauf.gestartetAm);
      if (grund === "tan" || tageBis(seit, today) <= -STOCKT_NACH_TAGEN) ergebnis.push({ schluessel: `abruf:${id}:${lauf.id}`, bank, grund, seit });
    }
  }
  return ergebnis.sort((a, b) => a.seit.localeCompare(b.seit) || a.bank.localeCompare(b.bank));
}
