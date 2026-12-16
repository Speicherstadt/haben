import { type AccountPurpose, direktKategorienFuerKonto, kategorienMitKonto } from "@haben/core";
import { ownAccountsOverview } from "../modules/eigene-konten/index.ts";
import { loadCompany } from "../modules/stammdaten/index.ts";

/*
 * Auswahl für den Zuordnungsdialog im Bankabgleich: die Kategorien, die ohne Beleg gehen (#324), mit der Nummer
 * ihres Sachkontos, und die eigenen Aufwandskonten der Firma (#270). Gefiltert wird am Feld, nicht hier.
 */
export async function zuordnungAuswahl(zweck: AccountPurpose | null) {
  const { kontenrahmen } = await loadCompany();
  return {
    kategorien: kategorienMitKonto(direktKategorienFuerKonto(zweck), kontenrahmen),
    ownAccounts: (await ownAccountsOverview()).accounts,
  };
}
