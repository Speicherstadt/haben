import { ZAHLUNGSART } from "../components/invoice-editor-abschnitte.ts";
import type { checkFreigabe, getFreigabe, runFreigabe } from "../server/functions/entwuerfe-freigeben.ts";
import { formatDate } from "./format.ts";

/* Seite „Entwürfe freigeben“ (#2638): was wählbar ist, die Übersicht über die Auswahl und das Ergebnis in Worten */

/** Prüfen liest nur und geht schnell; Festschreiben erzeugt je Rechnung PDF und E-Rechnung und wartet auf den Mailserver */
export const PRUEFEN_JE_AUFRUF = 25;
export const FREIGEBEN_JE_AUFRUF = 5;

export type FreigabeDaten = Awaited<ReturnType<typeof getFreigabe>>;
export type LaufDaten = NonNullable<FreigabeDaten["lauf"]>;
export type Entwurf = LaufDaten["entwuerfe"][number];
export type Pruefung = Awaited<ReturnType<typeof checkFreigabe>>[number];
export type Freigabe = Awaited<ReturnType<typeof runFreigabe>>[number];

const mehrzahl = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;

/** „abo · 01.09.2026 · 312 Entwürfe“ für die Auswahl */
export const laufName = ({ quelle, datum, entwuerfe, fehlgeschlagen }: FreigabeDaten["laeufe"][number]) =>
  [
    quelle,
    formatDate(datum),
    entwuerfe > 0 && mehrzahl(entwuerfe, "Entwurf", "Entwürfe"),
    fehlgeschlagen > 0 && `${mehrzahl(fehlgeschlagen, "E-Mail", "E-Mails")} gescheitert`,
  ]
    .filter(Boolean)
    .join(" · ");

/** Trennt, was ohne Rückfrage geht, von dem, was mit einem Grund liegen bleibt; der Grund gegen den Versand zählt nur mit Versand */
export function aufteilen(entwuerfe: readonly Entwurf[], pruefung: readonly Pruefung[], senden: boolean) {
  const geprueft = new Map(pruefung.map((p) => [p.id, p]));
  const mitGrund = entwuerfe.map((entwurf) => {
    const p = geprueft.get(entwurf.id);
    return { ...entwurf, version: p?.version ?? "", grund: p ? (p.grund ?? (senden ? p.mailGrund : null)) : "Noch nicht geprüft." };
  });
  return {
    waehlbar: mitGrund.filter((e) => e.grund === null),
    ausgeschlossen: mitGrund.flatMap((e) => (e.grund === null ? [] : [{ ...e, grund: e.grund }])),
  };
}

/** Anzahl, Summen und Zahlungsarten der Auswahl; eine Zahl bricht nicht von ihrer Zahlungsart um */
export function zusammen(entwuerfe: readonly Entwurf[]) {
  const summe = (feld: "net" | "tax" | "gross") => entwuerfe.reduce((n, e) => n + e[feld], 0);
  const arten = (Object.keys(ZAHLUNGSART) as (keyof typeof ZAHLUNGSART)[]).flatMap((art) => {
    const anzahl = entwuerfe.filter((e) => e.zahlungsart === art).length;
    return anzahl > 0 ? [`${anzahl}\u00a0×\u00a0${ZAHLUNGSART[art]}`] : [];
  });
  return { anzahl: entwuerfe.length, net: summe("net"), tax: summe("tax"), gross: summe("gross"), zahlungsarten: arten.join(", ") };
}

/** Was nach dem Festschreiben dasteht: „310 Rechnungen festgeschrieben. 308 per E-Mail gesendet, 2 E-Mails gescheitert.“ */
export function ergebnisText(ergebnis: readonly Freigabe[]): string {
  const fertig = ergebnis.filter((e) => e.nummer !== null).length;
  const offen = ergebnis.length - fertig;
  const gescheitert = ergebnis.filter((e) => e.versand?.status === "fehlgeschlagen").length;
  const gesendet = ergebnis.filter((e) => e.versand).length - gescheitert;
  const mails = [gesendet > 0 && `${gesendet} per E-Mail gesendet`, gescheitert > 0 && `${mehrzahl(gescheitert, "E-Mail", "E-Mails")} gescheitert`].filter(
    Boolean,
  );
  return [
    `${fertig === 0 ? "Keine Rechnung" : fertig === 1 ? "Eine Rechnung" : `${fertig} Rechnungen`} festgeschrieben.`,
    mails.length > 0 && `${mails.join(", ")}.`,
    offen > 0 && (offen === 1 ? "1 Entwurf bleibt offen." : `${offen} Entwürfe bleiben offen.`),
  ]
    .filter(Boolean)
    .join(" ");
}
