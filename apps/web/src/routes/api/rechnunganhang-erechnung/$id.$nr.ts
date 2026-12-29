import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { fileResponse } from "../../../server/file-response.ts";
import { lesend } from "../../../server/lese-route.ts";
import { rechnungERechnungAnhang } from "../../../server/modules/rechnungen/index.ts";

const eingabe = z.object({ id: z.uuid(), nr: z.coerce.number().int().min(0).max(1000) });

/** Anhang aus der E-Rechnung einer übernommenen Rechnung, immer als Download: Name und Typ nennt der Absender */
export const Route = createFileRoute("/api/rechnunganhang-erechnung/$id/$nr")({
  server: {
    handlers: {
      GET: lesend<"id" | "nr">(async ({ params }) => {
        const wahl = eingabe.safeParse(params);
        const anhang = wahl.success ? await rechnungERechnungAnhang(wahl.data.id, wahl.data.nr) : null;
        if (!anhang) return new Response("Nicht gefunden", { status: 404 });
        return fileResponse(anhang.bytes, { mimeType: "application/octet-stream", filename: anhang.filename }, true);
      }),
    },
  },
});
