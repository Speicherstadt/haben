import { bildPixel } from "./bildflaeche.ts";
import { estimateTokens, type TokenRates } from "./extraction-limits.ts";
import type { ReadableKind } from "./extraction-schema.ts";

/* Geschätzte Tokens einer Anfrage an einen OpenAI-kompatiblen Dienst (#1735), je nach Modell und Größe der Bilder */

/**
 * Ältere GPT-Modelle und alle anderen: Eine A4-Seite aus pdf-pages.ts zählt mit GPT-4o bei „high“ 85 + 6 × 170 = 1.105 Tokens, ein Foto
 * höchstens 85 + 8 × 170 = 1.445 (https://developers.openai.com/api/docs/guides/images-vision).
 * Ein Token hat im Deutschen eher drei als vier Zeichen. Die Antwort auf einen gewöhnlichen Beleg sind rund 1.300 Zeichen JSON.
 */
const OPENAI_COMPATIBLE: TokenRates = { charsPerToken: 3, perImage: 1_600, answer: 1_000 };

/**
 * Neuere GPT-Modelle (#4658), nicht gemessen. Text: Der Tokenizer fasst höchstens drei Ziffern zusammen und zählt Satzzeichen
 * einzeln (https://github.com/openai/tiktoken, o200k_base), Zeilen mit Positionen haben höchstens 2,2 Zeichen je Token. Antwort:
 * wie bei Claude, denn ab GPT-5.5 kommt das Denken dazu (https://developers.openai.com/api/docs/guides/reasoning).
 */
const GPT = { charsPerToken: 2, answer: 5_000 };
/**
 * Ein Bild zählt je angefangenem Feld von 32 × 32 Pixeln 1,2 Tokens (https://developers.openai.com/api/docs/guides/images-vision);
 * 1,3 deckt bei Seiten und Fotos auch die angefangenen Felder am Rand.
 */
const GPT_TOKENS_PER_PIXEL = 1.3 / (32 * 32);
/**
 * Auf so viele Felder verkleinert das Modell ein Bild, wenn die Anfrage wie hier kein `detail` nennt (gleiche Quelle). Ab
 * GPT-5.6 verkleinert es nicht mehr und lehnt größere Bilder ab; für GPT-6 nennen die Größenregeln nur gpt-6-astra.
 */
const GPT_MAX_PATCHES: readonly (readonly [RegExp, number])[] = [
  // Längere Kante höchstens 2.048 Pixel, also höchstens 64 × 64 Felder
  [/\bgpt-5\.[23]/i, 4_096],
  [/\bgpt-5\.4/i, 2_500],
  [/\bgpt-5\.5/i, 10_000],
  [/\bgpt-(5\.[6-9]|[6-9](?!\d))/i, 30_000],
];

/**
 * Werte für einen OpenAI-kompatiblen Dienst. `pixels` sind die Flächen der Bilder, null für ein Bild ohne lesbare Maße; bei
 * neueren GPT-Modellen zählt jedes so viel wie das größte.
 */
export function openAiRates(model: string, pixels: readonly (number | null)[]): TokenRates {
  const maxPatches = GPT_MAX_PATCHES.find(([name]) => name.test(model))?.[1];
  if (!maxPatches) return OPENAI_COMPATIBLE;
  const maxPixels = maxPatches * 32 * 32;
  const largest = Math.max(0, ...pixels.map((n) => Math.min(n ?? maxPixels, maxPixels)));
  return { ...GPT, perImage: Math.ceil(largest * GPT_TOKENS_PER_PIXEL) };
}

/** Ein Bild der Anfrage mit seiner Fläche, null ohne lesbare Maße */
export interface RequestImage {
  url: string;
  pixels: number | null;
}

export function requestImage(format: Exclude<ReadableKind, "pdf">, bytes: Uint8Array): RequestImage {
  return { url: `data:image/${format};base64,${Buffer.from(bytes).toString("base64")}`, pixels: bildPixel(bytes, format) };
}

/** Geschätzte Tokens: der Text der Anfrage ohne die Bilder, die einzeln zählen */
export function requestTokens(model: string, body: unknown, images: RequestImage[]): number {
  const imageChars = images.reduce((sum, { url }) => sum + url.length, 0);
  const pixels = images.map((image) => image.pixels);
  return estimateTokens(openAiRates(model, pixels), { textChars: JSON.stringify(body).length - imageChars, images: images.length });
}
