import { formatDate } from "../../../lib/format.ts";
import { UserError } from "../../errors.ts";
import { fehlertext } from "../../fehlertext.ts";
import { today } from "../../today.ts";
import { bewerteUmsatzlauf, mitAbrufprotokoll } from "../abrufprotokoll/index.ts";
import { bankgutschriftenSpeichern, keinAbrufStillgelegt, zuordnenNachImport } from "../bank/index.ts";
import type { Lieferung } from "./adapter.ts";
import { protokollAnbieter } from "./anbieter.ts";
import { lieferungSpeichern, stillgelegtesKonto } from "./lieferung-speichern.ts";
import { nachholbareZeitraeume, type Zeitraum } from "./nachholbar.ts";
import { ZahlungsdienstleisterError } from "./psp-error.ts";
import { ladeVerbindung, type Verbindung } from "./verbindungen.ts";

/*
 * Bankgutschriften eines gewählten Zeitraums nachholen, auch vor dem Stichtag der Quelle (#2504): PayPal gleicht eine Zahlung per
 * Lastschrift mit einer Gutschrift vom Bankkonto aus, und die ließ der Import früher weg. Ohne sie findet die Lastschrift auf dem
 * Bankkonto keine Gegenseite, und das Guthaben stimmt nicht. Wie weit das Konto abgerufen ist, ändert das Nachholen nirgends: Es
 * holt nur eine Art von Umsätzen und schreibt weder an der Verbindung noch einen Stand der Quelle (`recordBatch`).
 */

/** Fehler mit dem Grund, wenn sich der Zeitraum nicht nachholen lässt */
async function zeitraumPruefen({ row, adapter, config }: Verbindung, { von, bis }: Zeitraum, heute: string) {
  const stillgelegt = await stillgelegtesKonto(row.bankAccountId);
  if (stillgelegt) throw new ZahlungsdienstleisterError(keinAbrufStillgelegt(stillgelegt));
  const grenzen = (await nachholbareZeitraeume([row], heute)).get(row.id);
  if (!grenzen) throw new ZahlungsdienstleisterError("Nachholen geht erst nach einem gelungenen Abruf, der Umsätze übernommen hat.");
  if (von > bis) throw new ZahlungsdienstleisterError("„Bis“ liegt vor „Von“.", { felder: ["bis"] });
  if (bis > grenzen.bis) {
    throw new ZahlungsdienstleisterError(`Nachholen geht bis ${formatDate(grenzen.bis)}, dem Tag vor dem letzten Abruf.`, { felder: ["bis"] });
  }
  const fehler = adapter.einstellungFehler?.({ fetchFrom: von, config }, heute);
  if (fehler) throw new ZahlungsdienstleisterError(fehler, { felder: ["von"] });
}

export interface NachgeholtErgebnis {
  uebernommen: number;
  /** Standen schon im Konto, aus einer Datei oder einem Abruf */
  vorhanden: number;
  meldungen: string[];
}

/** Fragt den Anbieter; ein Fehler von ihm kommt als Satz an, sonst stünde beim Nutzer nur „Interner Fehler“ */
async function geholt({ row, adapter, zugang, config }: Verbindung, { von, bis }: Zeitraum, now: Date): Promise<Lieferung> {
  try {
    return await adapter.bankgutschriften!.holen(zugang, config, { dateFrom: von, dateTo: bis, accountId: row.accountId, now });
  } catch (error) {
    throw error instanceof UserError ? error : new ZahlungsdienstleisterError(`Abruf fehlgeschlagen: ${fehlertext(error)}`, { cause: error });
  }
}

async function holenUndSpeichern(actor: string, verbindung: Verbindung, zeitraum: Zeitraum, now: Date): Promise<NachgeholtErgebnis> {
  const lieferung = await geholt(verbindung, zeitraum, now);
  const { uebernommen, vorhanden, warnings } = await lieferungSpeichern(
    actor,
    verbindung.row,
    verbindung.row.bankAccountId!,
    lieferung,
    { now, art: "bankgutschriften" },
    bankgutschriftenSpeichern,
  );
  return { uebernommen, vorhanden, meldungen: [...new Set([...lieferung.meldungen, ...warnings])] };
}

/** Holt die Bankgutschriften des Zeitraums nach und übernimmt, was im Konto fehlt; steht als eigener Lauf im Abrufprotokoll */
export async function bankgutschriftenNachholen(actor: string, { id, ...zeitraum }: Zeitraum & { id: string }, now = new Date()): Promise<NachgeholtErgebnis> {
  const verbindung = await ladeVerbindung(id);
  if (!verbindung) throw new ZahlungsdienstleisterError("Die Verbindung gibt es nicht mehr.");
  await zeitraumPruefen(verbindung, zeitraum, today(now));
  const { row, adapter } = verbindung;
  const ergebnis = await mitAbrufprotokoll(
    actor,
    { anbieter: protokollAnbieter(adapter.provider), verbindungId: id, verbindungName: row.name, ausloeser: "hand" },
    () => holenUndSpeichern(actor, verbindung, zeitraum, now),
    ({ uebernommen, meldungen }) =>
      bewerteUmsatzlauf({
        neu: uebernommen,
        fehler: false,
        unvollstaendig: false,
        meldung: [`Bankgutschriften vom ${formatDate(zeitraum.von)} bis ${formatDate(zeitraum.bis)} nachgeholt.`, ...meldungen].join("\n"),
      }),
  );
  if (ergebnis.uebernommen > 0) await zuordnenNachImport();
  return ergebnis;
}
