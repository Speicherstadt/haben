import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { requireUser } from "../../../server/rollen.ts";
import { fileResponse } from "../../../server/file-response.ts";
import { externeAbrechnungDatei } from "../../../server/modules/lohn/index.ts";

/** Abrechnung des Lohnbüros, wie sie gebucht ist (#2159): /api/lohn/extern/<id>; ?download lädt herunter */
export const Route = createFileRoute("/api/lohn/extern/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const user = await requireUser(request, "inhaber");
        if (user instanceof Response) return user;
        const id = z.uuid().safeParse(params.id);
        if (!id.success) return new Response("Nicht gefunden", { status: 404 });
        const datei = await externeAbrechnungDatei(id.data);
        if (!datei) return new Response("Nicht gefunden", { status: 404 });
        return fileResponse(datei.bytes, datei, new URL(request.url).searchParams.has("download"));
      },
    },
  },
});
