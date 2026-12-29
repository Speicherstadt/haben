import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { lesend } from "../../../server/lese-route.ts";
import { fileResponse } from "../../../server/file-response.ts";
import { loadInvoiceAttachment } from "../../../server/modules/rechnungen/index.ts";

/** „Angebote und Rechnungen“ sieht nur Entwürfe, die Steuerberatung nur festgeschriebene Rechnungen */
const NUR = { inhaber: undefined, vertrieb: "entwuerfe", steuerberatung: "festgeschriebene" } as const;

/** Zusätzlicher Anhang einer Rechnung (#272), für den Inhaber im Entwurf wie nach dem Festschreiben */
export const Route = createFileRoute("/api/rechnungsanhang/$id")({
  server: {
    handlers: {
      GET: lesend<"id">(async ({ request, params }, user) => {
        const id = z.uuid().safeParse(params.id);
        if (!id.success) return new Response("Nicht gefunden", { status: 404 });
        const file = await loadInvoiceAttachment(id.data, NUR[user.role]);
        if (!file) return new Response("Nicht gefunden", { status: 404 });
        return fileResponse(file.bytes, file, new URL(request.url).searchParams.has("download"));
      }, "verkauf-lesen"),
    },
  },
});
