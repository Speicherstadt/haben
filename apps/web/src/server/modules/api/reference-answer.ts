import { fail, type ApiRequest, type ApiResult, type Handler } from "./http.ts";

const ATTEMPTS = [1, 2, 3];

/**
 * Anlegen mit externer Referenz (#1315): Zwischen der Suche nach der Rechnung und der Antwort kann jemand sie stornieren.
 * Dann meldet `attempt` null (respondToReference), und der Aufruf beginnt von vorn: Die Referenz ist jetzt frei, er legt die
 * neue Rechnung an. Bis dahin ist nichts geschrieben. Für jede Wiederholung muss jemand eine weitere Rechnung derselben
 * Referenz festgeschrieben und storniert haben; nach drei Versuchen ist Schluss.
 */
export function repeatWhenCancelled(attempt: (request: ApiRequest) => Promise<ApiResult | null>): Handler {
  return async (request) => {
    for (const _ of ATTEMPTS) {
      const result = await attempt(request);
      if (result) return result;
    }
    return fail(
      "unprocessable",
      "Die Rechnung zu dieser externen Referenz wurde während des Aufrufs mehrmals storniert. Nichts angelegt. Schick die Anfrage noch einmal.",
    );
  };
}
