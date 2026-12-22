import { z } from "zod";
import { listTags } from "../tags/index.ts";
import { ok, type ApiResult } from "./http.ts";
import type { ApiRoute } from "./routes.ts";
import { responseSchemas } from "./schemas.ts";

/* Tags über die REST-API (#2377): nur lesen. Vergeben werden sie mit tags an einem Kontakt, verwaltet in Haben. */

const tagSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    uses: z.number().int().describe("So oft zugeordnet, über alle Arten von Einträgen; bisher tragen nur Kontakte Tags"),
  })
  .register(responseSchemas, { id: "Tag" });

z.object({ data: z.array(tagSchema) }).register(responseSchemas, { id: "TagList" });

async function listTagsHandler(): Promise<ApiResult> {
  const tags = await listTags();
  return ok({ data: tags.map(({ id, name, uses }) => ({ id, name, uses })) });
}

export const TAG_ROUTES: ApiRoute[] = [
  {
    method: "GET",
    path: "/tags",
    scope: "kontakte:lesen",
    tag: "Tags",
    summary: "Tags auflisten",
    description: "Alle Tags, alphabetisch, mit der Zahl ihrer Kontakte. Neue Tags entstehen mit tags beim Anlegen oder Ändern eines Kontakts.",
    responses: { 200: { schema: "TagList", description: "Alle Tags" } },
    handler: listTagsHandler,
  },
];
