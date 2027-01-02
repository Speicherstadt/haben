import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { planSucheAusAbfrage } from "../../../lib/plan-auswahl.ts";
import { csvResponse, fileResponse } from "../../../server/file-response.ts";
import { lesend } from "../../../server/lese-route.ts";
import { planDatei } from "../../../server/modules/auswertungen/index.ts";
import { today } from "../../../server/today.ts";

/**
 * Planung als Datei (#1611): /api/auswertungen/planung/csv oder /pdf (A4 quer) mit derselben Abfrage wie die Seite
 * (lib/plan-auswahl.ts). Die Steuerberatung bekommt wie dort nur den gespeicherten Plan, der Vorschlag nennt Beträge aus Entwürfen.
 */
export const Route = createFileRoute("/api/auswertungen/planung/$format")({
  server: {
    handlers: {
      GET: lesend<"format">(async ({ request, params }, user) => {
        const format = z.enum(["csv", "pdf"]).safeParse(params.format);
        const suche = planSucheAusAbfrage(new URL(request.url).searchParams);
        const nichtGefunden = () => new Response("Nicht gefunden", { status: 404 });
        if (!format.success || !suche) return nichtGefunden();
        const { jahr, regler = 0, verteilung = "saisonal", uebernommen = [] } = suche;
        const datei = await planDatei({ jahr, vorgaben: { regler, verteilung }, uebernommen }, format.data, today(), user.role);
        if (!datei) return nichtGefunden();
        if (datei.format === "csv") return csvResponse(datei.csv, datei.filename);
        return fileResponse(datei.pdf, { mimeType: "application/pdf", filename: datei.filename }, true);
      }),
    },
  },
});
