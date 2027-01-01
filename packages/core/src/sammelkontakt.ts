/*
 * Rechnungen auf einem Sammelkontakt, etwa „Webshop-Kunden“, tragen den Empfänger der E-Rechnung im Käuferstand (#4484).
 * Diese Funktionen sind die eine Stelle, die entscheidet, ob und wie er neben dem Kontakt steht.
 */

const vergleichbar = (name: string) => name.trim().toLocaleLowerCase("de");

/** Der Name des Empfängers, wenn es einen gibt und er nicht der des Kontakts ist */
export function abweichenderEmpfaenger(kontakt: string, empfaenger: string | null | undefined): string | null {
  const name = empfaenger?.trim();
  return name && vergleichbar(name) !== vergleichbar(kontakt) ? name : null;
}

/** „Webshop-Kunden (Erika Muster)“; ohne abweichenden Empfänger nur der Kontakt */
export function kontaktMitEmpfaenger(kontakt: string, empfaenger: string | null | undefined): string {
  const name = abweichenderEmpfaenger(kontakt, empfaenger);
  return name ? `${kontakt} (${name})` : kontakt;
}

/** Der Kunde aus dem Käuferstand eines Belegs, wie ihn die Listen zeigen; ohne Käufer leer */
export const kaeuferAnzeige = (buyer: { name?: string; empfaenger?: { name: string } } | null | undefined): string =>
  kontaktMitEmpfaenger(buyer?.name ?? "", buyer?.empfaenger?.name);
