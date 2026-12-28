// Alles darf in den Index. Als Route, weil die Adresse der Sitemap aus DOKU_URL kommt.
import type { APIRoute } from "astro";
import { SITE } from "../site.ts";

export const GET: APIRoute = () =>
  new Response(`# Content-Signal (https://contentsignals.org/): Suche, Antworten von KI-Diensten und Training sind erlaubt.
# Für Sprachmodelle gibt es llms.txt und jede Seite als Markdown
User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=yes
Allow: /

Sitemap: ${SITE}/sitemap.xml
`);
