import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { auswahl, bwaSucheAusAbfrage } from "../../../lib/bwa-auswahl.ts";
import { lesend } from "../../../server/lese-route.ts";
import { csvResponse, fileResponse } from "../../../server/file-response.ts";
import { zeitraumSchema } from "../../../server/functions/schemas.ts";
import { bwaDatei } from "../../../server/modules/auswertungen/index.ts";
import { today } from "../../../server/today.ts";

/**
 * BWA als Datei (#1635): /api/auswertungen/bwa/csv oder /pdf mit derselben Abfrage wie die Seite (lib/bwa-auswahl.ts), das PDF
 * mit `papier=a3` quer auf A3 statt A4. Auch für die Steuerberatung.
 */
export const Route = createFileRoute("/api/auswertungen/bwa/$format")({
  server: {
    handlers: {
      GET: lesend<"format">(async ({ request, params }) => {
        const format = z.enum(["csv", "pdf"]).safeParse(params.format);
        const abfrage = new URL(request.url).searchParams;
        const papier = z
          .enum(["a4", "a3"])
          .default("a4")
          .safeParse(abfrage.get("papier") ?? undefined);
        const suche = bwaSucheAusAbfrage(abfrage);
        if (!format.success || !papier.success || !suche) return new Response("Nicht gefunden", { status: 404 });
        const { zeitraum, vergleich } = auswahl(suche);
        if (!zeitraumSchema.safeParse(zeitraum).success) return new Response("Zeitraum nicht möglich", { status: 400 });
        const datei = await bwaDatei({ zeitraum, vergleich, leer: suche.leer === 1 }, format.data, papier.data, today());
        if (datei.format === "csv") return csvResponse(datei.csv, datei.filename);
        return fileResponse(datei.pdf, { mimeType: "application/pdf", filename: datei.filename }, true);
      }),
    },
  },
});
