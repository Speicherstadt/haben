import { inCents, inMillis } from "@haben/core";
import { z } from "zod";
import { deliverSoon } from "../ablage/index.ts";
import { kleinunternehmerStand } from "../auswertungen/index.ts";
import { cancelExternalInvoice, correctExternalInvoice, externalReferenceSchema } from "../rechnungen/index.ts";
import { fail, notFound, ok, validate, type ApiRequest, type ApiResult } from "./http.ts";
import { invoiceBody } from "./invoices.ts";
import type { ApiRoute } from "./routes.ts";
import { invoiceSchema, requestSchemas, responseSchemas } from "./schemas.ts";

/*
 * POST /rechnungen/{id}/stornieren und /korrigieren (#3562): Ein Dienst, der seine Rechnungen über die API anlegt und
 * festschreiben lässt, storniert und korrigiert sie mit je eigenem Recht, nur für die Quelle des Tokens. Haben macht
 * dasselbe wie von Hand (rechnungen/external-cancellation.ts); nichts wird geändert oder gelöscht.
 */

const correctionRequestSchema = z
  .object({
    externalId: externalReferenceSchema.shape.externalId.describe(
      "Kennung der Korrektur beim Dienst, etwa gutschrift-4711; mit der Quelle des Tokens eindeutig. Dieselbe Kennung noch einmal legt keinen zweiten Beleg an.",
    ),
    lines: z
      .array(
        z
          .object({
            position: z.number().int().min(1).describe("Position der Rechnung wie in lines[].position"),
            quantity: inMillis(z.number().int().min(1)).optional().describe("Kleinere Menge in Tausendsteln; ohne Angabe die ganze Menge der Rechnung"),
            unitPrice: inCents(z.number().int().min(1))
              .optional()
              .describe("Kleinerer Einzelpreis in Cent, positiv, wie in der Rechnung netto oder brutto; ohne Angabe der Preis der Rechnung"),
          })
          .strict(),
      )
      .min(1)
      .max(200)
      .optional()
      .describe("Zu mindernde Positionen; ohne Angabe alle"),
    note: z.string().trim().max(2000).optional().describe("Hinweis auf dem Beleg, etwa der Grund der Korrektur"),
  })
  .strict()
  .register(requestSchemas, { id: "InvoiceCorrection" });

const cancelledSchema = invoiceSchema
  .extend({ storniert: z.boolean().describe("true: mit diesem Aufruf storniert; false: war schon storniert, das vorhandene Storno") })
  .register(responseSchemas, { id: "InvoiceCancelled" });

const correctedSchema = invoiceSchema
  .extend({ korrigiert: z.boolean().describe("true: mit diesem Aufruf festgeschrieben; false: die Korrektur mit dieser Kennung gab es schon") })
  .register(responseSchemas, { id: "InvoiceCorrected" });

type Ergebnis = Awaited<ReturnType<typeof cancelExternalInvoice>>;

/** Beleg wie bei GET /rechnungen/{id} mit dem Kennzeichen, ob dieser Aufruf ihn angelegt hat */
async function belegMitKennzeichen(result: Extract<Ergebnis, { ok: true }>, request: ApiRequest) {
  if (result.created) deliverSoon();
  return invoiceBody(result.invoice.id, request);
}

async function cancelHandler(request: ApiRequest): Promise<ApiResult> {
  // Ein Token mit dem Recht hat immer eine Quelle (mcpTokenInputSchema); ohne sie storniert es nichts
  if (!request.finalizeSource) return fail("forbidden", "Diesem Token ist keine Quelle zugeordnet.");
  const result = await cancelExternalInvoice(request.actor, request.params.id!, { source: request.finalizeSource, today: request.today });
  if (!result.ok) return fail(result.code, result.message);
  const body = await belegMitKennzeichen(result, request);
  return body ? ok({ ...body, storniert: result.created } satisfies z.output<typeof cancelledSchema>) : notFound("Rechnung nicht gefunden.");
}

async function correctHandler(request: ApiRequest): Promise<ApiResult> {
  const parsed = validate(correctionRequestSchema, request.body ?? {});
  if ("failure" in parsed) return parsed.failure;
  if (!request.finalizeSource) return fail("forbidden", "Diesem Token ist keine Quelle zugeordnet.");
  const result = await correctExternalInvoice(request.actor, request.params.id!, {
    ...parsed.data,
    source: request.finalizeSource,
    today: request.today,
    umsatzStand: kleinunternehmerStand,
  });
  if (!result.ok) return fail(result.code, result.message);
  const body = await belegMitKennzeichen(result, request);
  return body ? ok({ ...body, korrigiert: result.created } satisfies z.output<typeof correctedSchema>) : notFound("Rechnung nicht gefunden.");
}

const QUELLE = "Nur festgeschriebene Rechnungen aus der Quelle, für die das Token in Haben freigegeben ist.";

export const INVOICE_CORRECTION_ROUTES: ApiRoute[] = [
  {
    method: "POST",
    path: "/rechnungen/{id}/stornieren",
    scope: "rechnungen:stornieren",
    tag: "Rechnungen",
    summary: "Rechnung stornieren",
    description:
      `${QUELLE} Haben storniert wie mit „Stornieren“ an der Rechnung: Stornorechnung mit eigener Nummer, Datum heute, sofort ` +
      "festgeschrieben und gebucht, festgeschriebene Korrekturen bekommen je ein eigenes Storno; dazu der Webhook rechnung.storniert. " +
      "Ohne Body. Idempotent: Ist die Rechnung schon storniert, kommt das vorhandene Storno zurück.",
    responses: { 200: { schema: "InvoiceCancelled", description: "Das Storno, mit diesem Aufruf angelegt oder schon vorhanden" } },
    errors: {
      403: "Dem Token fehlt das Recht rechnungen:stornieren, oder die Rechnung kommt aus einer anderen Quelle",
      422: "Rückfrage wie in Haben, etwa eine in Haben angelegte Rechnung, ein Entwurf, eine Korrektur, ein Storno, eine ausgebuchte oder verrechnete Rechnung oder ein abgeschlossenes Jahr; nichts wird angelegt",
    },
    handler: cancelHandler,
  },
  {
    method: "POST",
    path: "/rechnungen/{id}/korrigieren",
    scope: "rechnungen:korrigieren",
    tag: "Rechnungen",
    summary: "Rechnungskorrektur festschreiben",
    description:
      `${QUELLE} Haben legt die Korrektur wie mit „Korrigieren“ an der Rechnung an (gewählte Positionen mit umgekehrtem Vorzeichen, ` +
      "auf Wunsch mit kleinerer Menge oder kleinerem Einzelpreis, Datum heute, Anhänge der Rechnung) und schreibt sie fest: Nummer, PDF, " +
      "E-Rechnung und Buchung, dazu der Webhook rechnung.festgeschrieben. Die Korrektur trägt die Quelle des Tokens und externalId.",
    requestBody: "InvoiceCorrection",
    responses: { 200: { schema: "InvoiceCorrected", description: "Die Korrektur, mit diesem Aufruf festgeschrieben oder schon vorhanden" } },
    errors: {
      403: "Dem Token fehlt das Recht rechnungen:korrigieren, oder die Rechnung kommt aus einer anderen Quelle",
      409: "externalId trägt schon ein anderer Beleg der Quelle",
      422: "Rückfrage wie in Haben, etwa eine in Haben angelegte Rechnung, eine unbekannte Position, mehr als in der Rechnung, eine Korrektur, die eine unbezahlte Rechnung ganz aufhebt (dann Storno), ein abgeschlossenes Jahr; nichts wird angelegt",
    },
    handler: correctHandler,
  },
];
