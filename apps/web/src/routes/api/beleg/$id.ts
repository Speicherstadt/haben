import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { lesend } from "../../../server/lese-route.ts";
import { fileResponse } from "../../../server/file-response.ts";
import { loadDocumentFile } from "../../../server/modules/belege/index.ts";

/** Originaldatei eines Belegs */
export const Route = createFileRoute("/api/beleg/$id")({
  server: {
    handlers: {
      GET: lesend<"id">(async ({ request, params }) => {
        const id = z.uuid().safeParse(params.id);
        if (!id.success) return new Response("Nicht gefunden", { status: 404 });
        const file = await loadDocumentFile(id.data);
        if (!file) return new Response("Nicht gefunden", { status: 404 });

        return fileResponse(file.bytes, file, new URL(request.url).searchParams.has("download"));
      }),
    },
  },
});
