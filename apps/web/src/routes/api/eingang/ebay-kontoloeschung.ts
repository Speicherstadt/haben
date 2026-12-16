import { createFileRoute } from "@tanstack/react-router";
import { empfangeEbayLoeschung } from "../../../server/modules/zahlungsdienstleister/index.ts";

export const Route = createFileRoute("/api/eingang/ebay-kontoloeschung")({
  server: {
    handlers: {
      GET: ({ request }) => empfangeEbayLoeschung(request),
      POST: ({ request }) => empfangeEbayLoeschung(request),
    },
  },
});
