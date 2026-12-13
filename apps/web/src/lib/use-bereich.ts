import { useRouteContext } from "@tanstack/react-router";
import type { FunktionId } from "./bereiche.ts";

/**
 * Ist die Funktion oder der Menüpunkt (Pfad wie `/leistungen`) unter Einstellungen › Bereiche eingeschaltet? Für Knöpfe
 * und Reiter, die dorthin führen; die Navigation filtert lib/navigation.ts
 */
export function useBereichAktiv(id: FunktionId | `/${string}`): boolean {
  return !useRouteContext({ from: "/_app" }).ausgeblendet.includes(id);
}
