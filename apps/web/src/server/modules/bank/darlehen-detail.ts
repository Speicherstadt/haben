import { type Cents, DARLEHEN_TEIL_KEYS, type DarlehenTeil } from "@haben/core";
import { db } from "../../db/index.ts";
import { today } from "../../today.ts";
import { zugeordneteZahlungen } from "./darlehen.ts";
import { darlehenAmTag } from "./darlehen-bestand.ts";

/** Ein Umsatz des Darlehens mit seinen Teilen, Beträge mit dem Vorzeichen des Umsatzes */
export interface Darlehenszahlung {
  umsatz: string;
  datum: string;
  betrag: Cents;
  teile: { teil: DarlehenTeil; betrag: Cents }[];
}

/** Jeder Teil einmal, Tilgung vor Zinsen: Auf zwei Kostenstellen verteilte Zinsen sind eine Angabe */
const zusammengefasst = (teile: Darlehenszahlung["teile"]): Darlehenszahlung["teile"] =>
  DARLEHEN_TEIL_KEYS.flatMap((teil) => {
    const gleiche = teile.filter((t) => t.teil === teil);
    return gleiche.length > 0 ? [{ teil, betrag: gleiche.reduce((summe, t) => summe + t.betrag, 0) }] : [];
  });

/** Zahlungen je Umsatz, die jüngste zuerst: Eine aufgeteilte Rate ist eine Zahlung mit Tilgung und Zinsen */
async function zahlungenJeUmsatz(loanId: string): Promise<Darlehenszahlung[]> {
  const jeUmsatz = new Map<string, Darlehenszahlung>();
  for (const { umsatz, datum, teil, betrag } of await zugeordneteZahlungen(db, loanId)) {
    const zahlung = jeUmsatz.get(umsatz) ?? { umsatz, datum, betrag: 0, teile: [] };
    jeUmsatz.set(umsatz, { ...zahlung, betrag: zahlung.betrag + betrag, teile: [...zahlung.teile, { teil, betrag }] });
  }
  return [...jeUmsatz.values()].reverse().map((z) => ({ ...z, teile: zusammengefasst(z.teile) }));
}

/** Detailseite eines Darlehens (#325): Bestand heute und der Verlauf seiner Zahlungen; null, wenn es das Darlehen nicht gibt */
export async function loanDetail(id: string) {
  const loan = (await darlehenAmTag(today())).find((l) => l.id === id);
  return loan ? { loan, zahlungen: await zahlungenJeUmsatz(id) } : null;
}
