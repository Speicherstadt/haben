import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import { z } from "zod";
import { EXTRACTION_INSTRUCTIONS, extractionSchema } from "./extraction-schema.ts";

/*
 * Das gemeinsame Schema in der Form, die Anthropic annimmt (#3687). Die API übersetzt es in eine Grammatik und lehnt zu
 * große mit 400 ab („The compiled grammar is too large“). Teuer sind Felder mit Union, also auch jedes „Text oder null“:
 * Bis Claude 5.5 sind höchstens 16 erlaubt, daneben gilt eine Grenze ohne Zahl für die ganze Grammatik
 * (https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules#schema-complexity-limits).
 *
 * Deshalb fragt Haben diese Felder hier als Pflichttext ab und liest einen leeren Text als null. Auswahlen, Listen und
 * Objekte behalten ihr null. Die Antwort geht danach durch dasselbe Zod-Schema wie bei jedem Anbieter.
 */

type Schema = z.core.JSONSchema.JSONSchema;

const JSON_SCHEMA = z.toJSONSchema(extractionSchema);
const ZOD_FORMAT = betaZodOutputFormat(extractionSchema);

export const ANTHROPIC_INSTRUCTIONS = `${EXTRACTION_INSTRUCTIONS}
Verlangt die Anweisung oder die Beschreibung eines Felds null, das Feld nimmt aber nur Text an, dann gib einen leeren Text zurück, nie das Wort „null“.`;

/** `items` als ein Schema, nicht als Liste oder boolean */
const istSchema = (items: Schema["items"]): items is Schema => typeof items === "object" && !Array.isArray(items);

/** So gibt Zod `z.string().nullable()` aus */
const istTextOderNull = ({ type }: Schema) => Array.isArray(type) && type.length === 2 && type.includes("string") && type.includes("null");

/** Dasselbe Schema mit Pflichttext, wo „Text oder null“ stand */
function mitPflichttext(schema: Schema): Schema {
  if (istTextOderNull(schema)) {
    return { type: "string", description: [schema.description, "leerer Text statt null, wenn die Angabe fehlt"].filter(Boolean).join("; ") };
  }
  return {
    ...schema,
    ...(schema.anyOf && { anyOf: schema.anyOf.map(mitPflichttext) }),
    ...(istSchema(schema.items) && { items: mitPflichttext(schema.items) }),
    ...(schema.properties && {
      properties: Object.fromEntries(Object.entries(schema.properties).map(([name, feld]) => [name, mitPflichttext(feld as Schema)])),
    }),
  };
}

/** Rückweg: leerer Text wird null, aber nur in Feldern, die null erlauben; das Wort „null“ zählt als leer */
function leerAlsNull(schema: Schema, wert: unknown): unknown {
  if (istTextOderNull(schema)) return typeof wert === "string" && ["", "null"].includes(wert.trim()) ? null : wert;
  const { items, properties } = schema.anyOf?.find((variante) => variante.type !== "null") ?? schema;
  if (Array.isArray(wert)) return istSchema(items) ? wert.map((eintrag) => leerAlsNull(items, eintrag)) : wert;
  if (!wert || typeof wert !== "object" || !properties) return wert;
  return Object.fromEntries(Object.entries(wert).map(([name, feld]) => [name, properties[name] ? leerAlsNull(properties[name] as Schema, feld) : feld]));
}

/** Ausgabeformat für `messages.parse`: gesendet wird das Schema mit Pflichttexten, geprüft gegen `extractionSchema` */
export const EXTRACTION_FORMAT: typeof ZOD_FORMAT = {
  ...ZOD_FORMAT,
  schema: transformJSONSchema(mitPflichttext(JSON_SCHEMA)) as typeof ZOD_FORMAT.schema,
  parse: (content) => ZOD_FORMAT.parse(JSON.stringify(leerAlsNull(JSON_SCHEMA, JSON.parse(content)))),
};
