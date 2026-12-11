import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { BILDBREITEN, SEITEN_HOECHSTENS } from "../../../lib/belegseiten.ts";
import { lesend } from "../../../server/lese-route.ts";
import { belegSeitenbild } from "../../../server/modules/belege/index.ts";

const eingabe = z.object({
  id: z.uuid(),
  nr: z.coerce.number().int().min(1).max(SEITEN_HOECHSTENS),
  breite: z.coerce
    .number()
    .int()
    .min(1)
    .max(BILDBREITEN[BILDBREITEN.length - 1]!),
});

const nichtGefunden = () => new Response("Nicht gefunden", { status: 404 });

/** Eine Seite eines PDF-Belegs als Bild für die Vorschau (#2155): /api/belegseite/<id>/<nr>?breite=<px> */
export const Route = createFileRoute("/api/belegseite/$id/$nr")({
  server: {
    handlers: {
      GET: lesend<"id" | "nr">(async ({ request, params }, user) => {
        const angaben = eingabe.safeParse({ ...params, breite: new URL(request.url).searchParams.get("breite") ?? BILDBREITEN[0] });
        if (!angaben.success) return nichtGefunden();
        const bild = await belegSeitenbild(user.id, angaben.data.id, angaben.data.nr, angaben.data.breite);
        if (bild === "ausgelastet") return new Response("Vorschau ausgelastet", { status: 429, headers: { "Cache-Control": "no-store" } });
        if (!bild) return nichtGefunden();
        return new Response(new Uint8Array(bild.bytes), {
          headers: {
            "Content-Type": bild.typ,
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'",
          },
        });
      }),
    },
  },
});
