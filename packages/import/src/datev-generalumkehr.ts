import type { DatevBooking } from "./datev.ts";

/*
 * Storno per Generalumkehr: „G“ oder „1“ in „Generalumkehr“ bzw. „Generalumkehr (GU)“ (DATEV-Format, Buchungsstapel,
 * Feld 118: https://developer.datev.de/de/file-formats/details/datev-format/format-description/booking-batch). Der Storno
 * steht in der Datei mit den Feldern der stornierten Buchung und getauschtem Soll/Haben: So exportiert die Kanzlei aus
 * DATEV, und so summiert datevSalden ihn gegen das Original.
 */

export const istGeneralumkehr = (b: Pick<DatevBooking, "raw">): boolean =>
  Object.entries(b.raw).some(([titel, wert]) => titel.startsWith("Generalumkehr") && ["1", "G"].includes(wert.trim().toUpperCase()));

/**
 * Felder, in denen zwei Buchungen übereinstimmen müssen, um dieselbe zu sein. Auch Kostenstellen und EU-Angaben: Eine
 * festgeschriebene Buchung, in der nur sie falsch sind, storniert die Kanzlei per Generalumkehr und bucht sie neu.
 */
export const datevFelder = (b: DatevBooking): string =>
  [
    b.date,
    b.amount,
    b.side,
    b.currency,
    b.account,
    b.contraAccount,
    b.buKey,
    b.voucherField1,
    b.voucherField2,
    b.text,
    b.costCenter1,
    b.costCenter2,
    b.euVatId,
    b.euTaxRate ?? "",
  ].join("\u0000");

const umgekehrt = (b: DatevBooking): DatevBooking => ({ ...b, side: b.side === "S" ? "H" : "S" });

/** datevFelder der Buchung, die dieser Storno aufhebt */
export const stornierteFelder = (b: DatevBooking): string => datevFelder(umgekehrt(b));

/** Soll/Haben zu tauschen ist dasselbe wie Konto und Gegenkonto zu tauschen; so schreibt es etwa Haben selbst (datev-export.ts) */
const imSoll = (b: DatevBooking): DatevBooking => (b.side === "S" ? b : { ...b, side: "S", account: b.contraAccount, contraAccount: b.account });

/** Je Storno die Buchung, die er aufhebt, jede höchstens einmal; null, wenn keine passt */
export function generalumkehrOriginale(bookings: readonly DatevBooking[]): Map<DatevBooking, DatevBooking | null> {
  const originale = new Map<string, DatevBooking[]>();
  const stornos = bookings.filter(istGeneralumkehr);
  if (stornos.length === 0) return new Map();
  for (const b of bookings) {
    if (istGeneralumkehr(b)) continue;
    const felder = datevFelder(imSoll(b));
    const gleiche = originale.get(felder);
    if (gleiche) gleiche.push(b);
    else originale.set(felder, [b]);
  }
  return new Map(stornos.map((b) => [b, originale.get(datevFelder(imSoll(umgekehrt(b))))?.shift() ?? null]));
}
