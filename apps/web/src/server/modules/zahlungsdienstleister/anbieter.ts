import type { AbrufAnbieter } from "../abrufprotokoll/index.ts";
import type { PspAdapter } from "./adapter.ts";
import { paypalAdapter } from "./paypal.ts";
import { stripeAdapter } from "./stripe.ts";
import { ebayAdapter } from "./ebay.ts";
import { ZahlungsdienstleisterError } from "./psp-error.ts";

/*
 * Die Anbieter mit Adapter (#1729). Ein neuer Anbieter kommt mit seinem Adapter hier dazu; Tabelle, Zeitplan und Oberfläche
 * nehmen ihn dann auf (die übrigen Einträge: Skill anbindung-hinzufuegen). Die Reihenfolge ist die im Dialog „Anbieter wählen“ auf der Bankseite.
 */
export const ANBIETER = [stripeAdapter, paypalAdapter, ebayAdapter] as unknown as readonly PspAdapter[];

export function adapterFuer(provider: string): PspAdapter | null {
  return ANBIETER.find((a) => a.provider === provider) ?? null;
}

/** Anbieter des Abrufprotokolls; die Adapter heißen wie seine Werte */
export function protokollAnbieter(provider: string): AbrufAnbieter {
  if (provider === "stripe" || provider === "paypal" || provider === "ebay") return provider;
  throw new ZahlungsdienstleisterError(`Für „${provider}“ gibt es keinen Abruf.`);
}
