import { addDays, type Cents, germanDay } from "@haben/core";
import { sql } from "drizzle-orm";
import { bankkontoStand } from "../../../lib/kontenkarten.ts";
import type { LetzterBankstand } from "../../../lib/letzter-bankstand.ts";
import { db } from "../../db/index.ts";
import { listAccounts } from "../bank/index.ts";

/*
 * Kontostände zu Beginn der Vorschau. Vorschlag in #1381, bis der Maintainer entscheidet: Geschäfts-, Steuer-,
 * Zahlungsdienstleisterkonten und Kreditkarten (#2615, mit ihrem Saldo, meist eine Schuld; allein machen sie ihn nicht bekannt) bilden den Bestand, Rücklagekonten stehen daneben, private Konten zählen nicht; ausgeschlossene
 * Konten liefert `listAccounts` gar nicht erst. Der Stand ist der Schlusssaldo des letzten Imports (bei Zahlungsdienstleistern
 * Anfangsbestand plus Umsätze, ohne Anfangsbestand nur die Summe der Umsätze, #2503; bei einem Bankkonto ohne Salden im
 * Auszug sein Anfangsbestand plus Umsätze, #2735; nennt nur der letzte Import keinen, der letzte bekannte der Bank, #4343); ist er
 * älter als drei Tage, zeigt die Seite einen Hinweis mit Datum.
 */

/** Ab so vielen Tagen gilt ein Kontostand als alt */
export const ALTER_KONTOSTAND_TAGE = 3;

export interface Kontostand {
  id: string;
  name: string;
  zweck: "geschaeft" | "steuer" | "ruecklage" | "kreditkarte" | "zahlungsdienstleister";
  /** null: kein Saldo bekannt (Datei-Import ohne Saldo oder noch nichts importiert) */
  stand: Cents | null;
  /** Tag des Stands; null ohne Import */
  datum: string | null;
  /** Nennt der neueste Import keinen Kontostand: woher der Stand kommt (#4343) */
  bankstand: LetzterBankstand | null;
  /** Älter als drei Tage */
  alt: boolean;
  /** Dienstleister ohne Anfangsbestand: Der Stand ist nur die Summe der Umsätze seit diesem Tag */
  seit: string | null;
  /** Umsätze, die noch keiner Rechnung oder keinem Beleg zugeordnet sind: deren Posten stehen noch offen in der Vorschau */
  offeneUmsaetze: number;
}

export interface Kontostaende {
  konten: Kontostand[];
  /** Summe der Konten im Bestand mit bekanntem Stand */
  bestand: Cents;
  /** IDs der Konten, aus deren bekanntem Stand `bestand` besteht */
  bestandIds: string[];
  /** Summe der Rücklagekonten, nur ausgewiesen */
  ruecklage: Cents;
  /** Mindestens ein Konto im Bestand außer den Kreditkarten hat einen Stand; sonst ist der Startwert 0 € nur geraten und der Mindestbestand warnt nicht */
  bekannt: boolean;
}

/** Zählt zum Startstand der Vorschau: alle Konten außer Rücklagen */
const imBestand = (k: Pick<Kontostand, "zweck">): boolean => k.zweck !== "ruecklage";

type Konto = Awaited<ReturnType<typeof listAccounts>>[number];

/**
 * Tag des letzten Imports. Rechnet Haben nach einer Lücke nicht weiter, ist es der Tag, von dem der Stand der Bank ist (#4343); rechnet
 * es weiter, höchstens der Tag des Imports, denn manche Dateien nennen einen Zeitraum, der noch läuft
 */
function tagDesStands({ letzterBankstand, lastImport }: Konto): string | null {
  if (letzterBankstand?.danach === "luecke") return letzterBankstand.vom;
  const bis = lastImport?.periodTo ?? null;
  if (!letzterBankstand || bis === null) return bis;
  return [bis, germanDay(lastImport!.createdAt)].toSorted()[0]!;
}

/** Stand des Kontos und der Tag, zu dem er gehört; null, wo keiner bekannt ist */
export const kontoStand = (a: Konto): { stand: Cents | null; datum: string | null } => ({
  stand: a.purpose === "zahlungsdienstleister" ? a.providerBalance : bankkontoStand(a),
  datum: tagDesStands(a),
});

export async function kontostaende(heute: string): Promise<Kontostaende> {
  // Ein stillgelegtes Konto (#2899) ist aufgelöst: Sein Stand bleibt alt und gehört nicht mehr zum Bestand
  const accounts = (await listAccounts()).filter((a) => a.purpose !== "privat" && !a.closedOn);
  const konten = accounts.map((a): Kontostand => {
    const { stand, datum } = kontoStand(a);
    return {
      id: a.id,
      name: a.name,
      zweck: a.purpose as Kontostand["zweck"],
      stand,
      datum,
      bankstand: a.letzterBankstand,
      alt: datum !== null && datum < addDays(heute, -ALTER_KONTOSTAND_TAGE),
      seit: a.providerBalanceSince,
      offeneUmsaetze: a.openCount,
    };
  });
  const summe = (liste: Kontostand[]) => liste.reduce((s, k) => s + (k.stand ?? 0), 0);
  // Ein Zahlungsdienstleister ohne Umsätze und Anfangsbestand steht mit 0 € da, kennt aber so wenig einen Stand wie eine Datei ohne Saldo
  const imBestandBekannt = accounts.filter(
    (a, i) => imBestand(konten[i]!) && konten[i]!.stand !== null && (a.purpose !== "zahlungsdienstleister" || a.hasTransactions || a.providerOpening !== null),
  );
  return {
    konten,
    bestand: summe(konten.filter(imBestand)),
    bestandIds: imBestandBekannt.map((a) => a.id),
    ruecklage: summe(konten.filter((k) => !imBestand(k))),
    bekannt: imBestandBekannt.some((a) => a.purpose !== "kreditkarte"),
  };
}

/**
 * Tag des ersten Bankumsatzes der Konten im Bestand (nicht privat, keine Rücklage, nicht ausgeschlossen), ohne Kreditkarten:
 * Über sie zahlt man das Finanzamt nicht; null ohne Umsätze. Davor erkennt Haben nicht, ob ein Steuertermin gezahlt ist (liquiditaet-steuern.ts).
 */
export async function bankdatenBeginn(): Promise<string | null> {
  const [row] = await db.execute<{ ab: string | null }>(sql`
    select min(t.booking_date)::text as ab from bank_transactions t join bank_accounts a on a.id = t.bank_account_id
    where a.excluded_at is null and a.purpose not in ('privat', 'ruecklage', 'kreditkarte')`);
  return row?.ab ?? null;
}
