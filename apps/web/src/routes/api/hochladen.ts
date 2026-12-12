import { createFileRoute } from "@tanstack/react-router";
import { SSO_VORAB_HEADER, SSO_VORAB_VALUE } from "../../lib/sso-vorab.ts";
import { TEIL_GROESSE } from "../../lib/teil-upload-transfer.ts";
import { readBodyLimited } from "../../server/body-limit.ts";
import { UserError } from "../../server/errors.ts";
import { requireUser } from "../../server/rollen.ts";
import { ssoSitzungAbgelaufen } from "../../server/sso-policy.ts";
import { teilAnhaengen, uploadBeginnen } from "../../server/teil-upload.ts";

/** Nur eine Ablehnung vor dem Lesen und Schreiben darf der Browser nach SSO-Erneuerung wiederholen. */
function uploadAblehnung(request: Request, response: Response): Response {
  if (response.status === 401 && ssoSitzungAbgelaufen(request.headers, false)) response.headers.set(SSO_VORAB_HEADER, SSO_VORAB_VALUE);
  return response;
}

/** Fachfehler als 400 mit seiner Meldung, die der Browser zeigt (lib/teil-upload.ts) */
async function alsAntwort(arbeit: () => Promise<Response>): Promise<Response> {
  try {
    return await arbeit();
  } catch (error) {
    if (error instanceof UserError) return new Response(error.message, { status: 400 });
    throw error;
  }
}

/** Die Angaben zur Datei aus der Ankündigung; uploadBeginnen prüft sie */
function angabenLesen(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    throw new UserError("Ungültige Angaben zur Datei.");
  }
}

/** Uploads in Teilen (#1301): POST kündigt eine Datei an, PUT hängt einen Teil an; die Server Function bekommt dann den Verweis */
export const Route = createFileRoute("/api/hochladen")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const user = await requireUser(request, "inhaber");
        if (user instanceof Response) return uploadAblehnung(request, user);
        const body = await readBodyLimited(request, 4096);
        if (!body) return new Response("Anfrage zu groß", { status: 413 });
        return alsAntwort(async () => Response.json({ id: await uploadBeginnen(user.id, angabenLesen(body)) }));
      },
      PUT: async ({ request }) => {
        const user = await requireUser(request, "inhaber");
        if (user instanceof Response) return uploadAblehnung(request, user);
        const url = new URL(request.url);
        const roh = url.searchParams.get("offset");
        const offset = roh === null ? Number.NaN : Number(roh);
        if (!Number.isSafeInteger(offset) || offset < 0) return new Response("Ungültiger Offset", { status: 400 });
        const bytes = await readBodyLimited(request, TEIL_GROESSE);
        if (!bytes) return new Response("Teil zu groß", { status: 413 });
        return alsAntwort(async () => {
          await teilAnhaengen(user.id, url.searchParams.get("id"), { offset, bytes, sha256: request.headers.get("x-teil-sha256") });
          return new Response(null, { status: 204 });
        });
      },
    },
  },
});
