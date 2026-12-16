import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { requireUser } from "../../../server/rollen.ts";
import { fileResponse } from "../../../server/file-response.ts";
import { beschlussDatei } from "../../../server/modules/jahreserklaerung/index.ts";

export const Route = createFileRoute("/api/gesellschafterbeschluss/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const user = await requireUser(request, "inhaber");
        if (user instanceof Response) return user;
        const id = z.uuid().safeParse(params.id);
        const art = z.enum(["vorlage", "unterschrift"]).safeParse(new URL(request.url).searchParams.get("art"));
        if (!id.success || !art.success) return new Response("Nicht gefunden", { status: 404 });
        const file = await beschlussDatei(id.data, art.data);
        if (!file) return new Response("Nicht gefunden", { status: 404 });
        return fileResponse(file.bytes, { mimeType: "application/pdf", filename: file.filename }, true);
      },
    },
  },
});
