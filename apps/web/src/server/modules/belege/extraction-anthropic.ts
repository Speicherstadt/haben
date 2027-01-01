import Anthropic from "@anthropic-ai/sdk";
import { isPdfError } from "@speicherstadt/pdf";
import { KI_NICHT_BEREIT } from "../../../lib/belegauslesung.ts";
import { mitPdf } from "../../pdf-leser.ts";
import type { DocumentKind } from "../../storage.ts";
import { ANTHROPIC_FORMAT } from "./extraction-anthropic-format.ts";
import type { ExtractionConfig } from "./extraction-config.ts";
import { CLAUDE_PDF, CLAUDE_PHOTO, estimateTokens, openGate, type RequestGate } from "./extraction-limits.ts";
import { EXTRACTION_INSTRUCTIONS, EXTRACTION_REQUEST, ExtractionError, readableKind, type ProviderResult } from "./extraction-schema.ts";
import { pdfPageTexts } from "./pdf-seitentext.ts";

type AnthropicConfig = Extract<ExtractionConfig, { provider: "anthropic" }>;

/** Liest einen Beleg (PDF oder Bild) mit Claude aus; PDFs nimmt die API direkt. */
export async function extractWithAnthropic(
  config: AnthropicConfig,
  bytes: Uint8Array,
  kind: DocumentKind,
  gate: RequestGate = openGate,
): Promise<ProviderResult> {
  const readable = readableKind(kind);
  await gate(await requestTokens(bytes, readable === "pdf", JSON.stringify(ANTHROPIC_FORMAT).length));
  const data = Buffer.from(bytes).toString("base64");
  const source: Anthropic.Beta.BetaContentBlockParam =
    readable === "pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
      : { type: "image", source: { type: "base64", media_type: `image/${readable}`, data } };

  // Ohne Wiederholungen des SDK: Jede Anfrage geht durch das Tor der Grenzen (#1735), und bei „ausgelastet“ fragt Haben
  // nicht sofort erneut, sondern höchstens nach der eingestellten Wartezeit über die Warteschlange (#3627)
  const client = new Anthropic({ apiKey: config.apiKey, maxRetries: 0 });
  // Nicht `messages.parse`: Das wirft bei unfertigem JSON, bevor der Abbruchgrund zu sehen ist (#4562)
  const response = await client.beta.messages.create({
    model: config.model,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    // Bei einer Ablehnung beantwortet ein passendes Ersatzmodell dieselbe Anfrage (bei Anthropic, kein anderer Anbieter).
    fallbacks: "default",
    output_config: { effort: "medium", format: ANTHROPIC_FORMAT },
    system: EXTRACTION_INSTRUCTIONS,
    messages: [{ role: "user", content: [source, { type: "text", text: EXTRACTION_REQUEST }] }],
  });

  if (response.stop_reason === "refusal") {
    throw new ExtractionError("Die KI hat die Auslesung abgelehnt. Bitte die Felder von Hand ausfüllen.", "abgelehnt");
  }
  // Der letzte Textblock: Ein früherer kann unfertiges JSON tragen, sagt die Anleitung von Anthropic zu 5.6
  const text = response.content.findLast((block) => block.type === "text")?.text;
  // Nur „end_turn“ hält das Schema ein, sonst zählt auch ein vollständiges JSON nicht
  if (response.stop_reason !== "end_turn" || !text) {
    throw new ExtractionError(
      "Die KI-Antwort war unvollständig. Bitte erneut versuchen oder von Hand ausfüllen.",
      response.stop_reason === "schema_enforcement_failed" ? "schema-verfehlt" : "unvollstaendig",
    );
  }
  return { extraction: ANTHROPIC_FORMAT.parse(text), warnings: [] };
}

/** So viele Seiten nimmt die API je Anfrage, ohne 1 Mio. Tokens Kontext nur 100 (https://platform.claude.com/docs/en/build-with-claude/pdf-support) */
const MAX_PDF_PAGES = 600;
/** Eine dichte Seite hat 3.000 Tokens Text (gleiche Quelle) */
const DENSE_PAGE_CHARS = 3_000 * CLAUDE_PDF.charsPerToken;
const PAGE_COUNT_TIMEOUT_MS = 30_000;

/** Geschätzte Tokens: Die API liest jede Seite eines PDFs als Text und als Bild. null, wenn sich die Seiten nicht zählen ließen. */
async function requestTokens(bytes: Uint8Array, pdf: boolean, schemaChars: number): Promise<number | null> {
  const fixedChars = EXTRACTION_INSTRUCTIONS.length + EXTRACTION_REQUEST.length + schemaChars;
  if (!pdf) return estimateTokens(CLAUDE_PHOTO, { textChars: fixedChars, images: 1 });
  const size = await pdfSize(bytes);
  return size && estimateTokens(CLAUDE_PDF, { textChars: fixedChars + size.textChars, images: size.pages });
}

/** Seiten und Zeichen eines PDFs. Ließ sich der Text nicht rechtzeitig lesen, gilt jede Seite als dicht. */
async function pdfSize(bytes: Uint8Array): Promise<{ pages: number; textChars: number } | null> {
  const texts = await pdfPageTexts(bytes, MAX_PDF_PAGES);
  if (texts) return { pages: texts.pages.length, textChars: texts.pages.reduce((sum, page) => sum + page.length, 0) };
  const pages = await pageCount(bytes);
  return pages === null ? null : { pages, textChars: pages * DENSE_PAGE_CHARS };
}

/** Ein kaputtes PDF gilt als eine Seite; null, wenn der PDF-Leser ausgelastet ist. */
async function pageCount(bytes: Uint8Array): Promise<number | null> {
  try {
    return await mitPdf(bytes, PAGE_COUNT_TIMEOUT_MS, (reader, source, signal) => reader.pageCount(source, { signal }));
  } catch (error) {
    return isPdfError(error) && (error.code === "busy" || error.code === "timeout") ? null : 1;
  }
}

/** Ausgelastet, keine Verbindung (auch Zeitüberschreitung) oder Fehler des Dienstes (5xx, auch 529 „overloaded“): vorübergehend (#3627) */
export function isTransientAnthropicError(error: unknown): boolean {
  return error instanceof Anthropic.RateLimitError || error instanceof Anthropic.APIConnectionError || error instanceof Anthropic.InternalServerError;
}

/** Ausgelastet (429), nicht verfügbar (503) oder die ganze API überlastet (529 „overloaded“) */
const NICHT_BEREIT = new Set<number | undefined>([429, 503, 529]);

/** Meldung für Fehler des Anthropic-SDK; null, wenn es keiner ist */
export function describeAnthropicError(error: unknown): string | null {
  if (error instanceof Anthropic.AuthenticationError) return "Der Anthropic-API-Schlüssel ist ungültig.";
  if (error instanceof Anthropic.APIError && NICHT_BEREIT.has(error.status)) return KI_NICHT_BEREIT;
  // Nicht `message`: Darin nennt das SDK auch den Pfad der Adresse, bei einem Gateway womöglich mit Schlüssel
  if (error instanceof Anthropic.BadRequestError) return `Die KI konnte den Beleg nicht verarbeiten: ${error.apiMessage ?? `HTTP ${error.status}`}`;
  if (error instanceof Anthropic.APIConnectionError) return "Keine Verbindung zur KI. Bitte später erneut versuchen.";
  if (error instanceof Anthropic.APIError) return `Fehler der KI-Schnittstelle (${error.status ?? "?"}).`;
  return null;
}
