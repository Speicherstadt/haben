import { formatEuro } from "@haben/core";
import type { getErinnerungen, runErinnerungen } from "../server/functions/zahlungserinnerung.ts";
import { abschlussText, FREIGEBEN_JE_AUFRUF } from "./freigabe.ts";
import { arbeiteInPaketen, type Steuerung } from "./freigabe-ablauf.ts";

/* Vorbereitete Zahlungserinnerungen freigeben (#4064), ohne React */

export type ErinnerungsDaten = Awaited<ReturnType<typeof getErinnerungen>>;
export type Erinnerung = ErinnerungsDaten["bereit"][number];
type Ergebnis = Awaited<ReturnType<typeof runErinnerungen>>[number];
export type FreigabeAufruf = (auswahl: Pick<Erinnerung, "id" | "open" | "empfaenger">[]) => Promise<Ergebnis[]>;

/** „Eine Zahlungserinnerung“, „3 Zahlungserinnerungen“ */
export const erinnerungenText = (n: number) => (n === 1 ? "Eine Zahlungserinnerung" : `${n} Zahlungserinnerungen`);

export const summeText = (auswahl: readonly Pick<Erinnerung, "open">[]) => formatEuro(auswahl.reduce((summe, e) => summe + e.open, 0));

/** Warum die Erinnerung nicht hinausging; null, wenn sie gesendet ist */
const grund = (e: Ergebnis) => e.fehler ?? (e.versand?.status === "fehlgeschlagen" ? e.versand.fehler : null);

/** Gibt die Auswahl in Paketen frei; `nichtFreigegeben` hat ihren Grund nur hier, gescheiterte E-Mails stehen danach in „Nicht gesendet“ */
export async function erinnerungenFreigeben(auswahl: readonly Erinnerung[], aufruf: FreigabeAufruf, steuerung: Steuerung) {
  const namen = new Map(auswahl.map((e) => [e.id, e]));
  const { fertig, ...ende } = await arbeiteInPaketen(
    auswahl.map(({ id, open, empfaenger }) => ({ id, open, empfaenger })),
    aufruf,
    FREIGEBEN_JE_AUFRUF,
    steuerung,
  );
  const gesendet = fertig.filter((e) => grund(e) === null).length;
  const offen = fertig.length - gesendet;
  const text = [`${gesendet === 0 ? "Keine Zahlungserinnerung" : erinnerungenText(gesendet)} gesendet.`, offen > 0 && `${offen} nicht gesendet.`];
  return {
    nichtFreigegeben: fertig.flatMap((e) => {
      const erinnerung = namen.get(e.id);
      return e.fehler && erinnerung ? [{ id: e.id, kunde: erinnerung.customer, zeile: erinnerung.number, grund: e.fehler }] : [];
    }),
    meldung: abschlussText(text.filter(Boolean).join(" "), ende),
    gelungen: !ende.fehler && offen === 0,
  };
}
