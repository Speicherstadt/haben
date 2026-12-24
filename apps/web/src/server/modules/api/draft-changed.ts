import { fail, type ApiRequest, type ApiResult, type Handler } from "./http.ts";

const ATTEMPTS = [1, 2, 3];

/**
 * Ändern eines Entwurfs (#3967): `attempt` liest ihn, ergänzt die genannten Felder und schreibt ihn ganz zurück. Hat ihn seit dem
 * Lesen jemand geändert, etwa im Editor, meldet `attempt` null und hat nichts geschrieben; der Aufruf beginnt dann von vorn
 * am neuen Stand. Sonst schriebe er die alten Werte der übrigen Felder zurück. Nach drei Versuchen ist Schluss.
 */
export function repeatWhenDraftChanged(attempt: (request: ApiRequest) => Promise<ApiResult | null>): Handler {
  return async (request) => {
    for (const _ of ATTEMPTS) {
      const result = await attempt(request);
      if (result) return result;
    }
    return fail("conflict", "Der Entwurf wurde während des Aufrufs mehrmals geändert. Nichts gespeichert. Schick die Anfrage noch einmal.");
  };
}
