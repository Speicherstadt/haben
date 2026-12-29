import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { fileResponse } from "../../../server/file-response.ts";
import { archivERechnungAnhang } from "../../../server/modules/archiv/index.ts";
import { requireUser } from "../../../server/rollen.ts";

const eingabe = z.object({ id: z.uuid(), nr: z.coerce.number().int().min(0).max(1000) });

/** Anhang aus der E-Rechnung eines Altbelegs, immer als Download: Name und Typ nennt der Absender */
export const Route = createFileRoute("/api/altbeleganhang/$id/$nr")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const user = await requireUser(request, "inhaber");
        if (user instanceof Response) return user;
        const wahl = eingabe.safeParse(params);
        const anhang = wahl.success ? await archivERechnungAnhang(wahl.data.id, wahl.data.nr) : null;
        if (!anhang) return new Response("Nicht gefunden", { status: 404 });
        return fileResponse(anhang.bytes, { mimeType: "application/octet-stream", filename: anhang.filename }, true);
      },
    },
  },
});
