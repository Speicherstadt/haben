import { addDays, type Cents, formatEuro } from "@haben/core";

function germanDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

/** Ein Import für `lueckenlosBis`; `von` ist null, wenn er keinen Zeitraum nennt, ein Saldo, wenn er ihn nicht nennt */
export interface Importzeitraum {
  von: string | null;
  bis: string;
  anfang: Cents | null;
  ende: Cents | null;
}

/** Am Tag danach oder früher begonnen, oder dazwischen lagen nur Tage ohne Umsatz: Der Saldo blieb gleich */
const schliesstAn = (davor: Importzeitraum, von: string, anfang: Cents | null) => von <= addDays(davor.bis, 1) || (anfang !== null && anfang === davor.ende);

/**
 * Bis zu welchem Tag die Umsätze ab `seit` ohne Lücke da sind (#4064): Vor der ersten Lücke ist Schluss, auch wenn spätere Tage
 * da sind. null, wenn schon der Anfang fehlt. Ein Import ohne genannten Beginn gilt als anschließend, prüfen lässt er sich nicht.
 */
export function lueckenlosBis(importe: readonly Importzeitraum[], seit: string): string | null {
  const folge = importe.toSorted((a, b) => (a.von ?? a.bis).localeCompare(b.von ?? b.bis));
  // let: Jeder Import setzt den Stand fort, bis einer nicht mehr anschließt
  let stand: Importzeitraum | null = null;
  for (const i of folge) {
    if (i.von !== null && i.von > seit && !(stand && schliesstAn(stand, i.von, i.anfang))) break;
    if (!stand || i.bis >= stand.bis) stand = i;
  }
  return stand?.bis ?? null;
}

/** Saldenprüfung: Anfangssaldo des neuen Imports muss dem Endsaldo des vorigen entsprechen. */
export function checkBalanceContinuity(
  previous: { closingBalance?: Cents; periodTo?: string } | null,
  next: { openingBalance?: Cents; periodFrom?: string; periodTo?: string },
): { ok: boolean; message?: string; hinweis?: string } {
  if (previous === null) {
    return { ok: true, message: "Erster Import für dieses Konto; es gibt keinen Endsaldo zum Vergleich." };
  }
  if (previous.closingBalance === undefined || next.openingBalance === undefined) {
    const missing = previous.closingBalance === undefined ? "Der vorige Import nennt keinen Endsaldo" : "Dieser Import nennt keinen Anfangssaldo";
    return { ok: true, message: `${missing}; die Salden können nicht geprüft werden.` };
  }
  if (previous.closingBalance === next.openingBalance) return { ok: true };
  // Überlappende Zeiträume: Salden sind erst nach Abzug der Dubletten vergleichbar. Ein leerer Auszug hat
  // keinen Anfang, aber ein Ende; für ihn zählt das Enddatum als Zeitpunkt.
  const nextStart = next.periodFrom ?? next.periodTo;
  if (previous.periodTo && nextStart && nextStart <= previous.periodTo) {
    return {
      ok: true,
      hinweis: `Der Zeitraum überschneidet sich mit einem vorhandenen Import (bis ${germanDate(previous.periodTo)}); die Salden können nicht direkt verglichen werden.`,
    };
  }
  const since = previous.periodTo ? ` (Stand ${germanDate(previous.periodTo)})` : "";
  const diff = next.openingBalance - previous.closingBalance;
  return {
    ok: false,
    message: `Lücke: Anfangssaldo ${formatEuro(next.openingBalance)} passt nicht zum Endsaldo ${formatEuro(previous.closingBalance)}${since} des vorigen Imports. Differenz ${formatEuro(diff)}; vermutlich fehlen Umsätze dazwischen.`,
  };
}
