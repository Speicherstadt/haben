import { z } from "zod";
import { loadFile } from "../../storage.ts";
import { meldeVersandAusgang, outgoingEntry, rechnungZurDatei, type OutgoingRow } from "../belege/index.ts";
import { foreignDeliveryCheck, manualDispatchesFor, MarkierungError, markDispatched, versandMeldungSchema, type VersandMeldung } from "../rechnungen/index.ts";
import { ENTRY_NOT_FOUND, entryOut } from "./fremdrechnungen.ts";
import { fail, issuesOnlyAt, notFound, ok, validate, type ApiRequest, type ApiResult } from "./http.ts";
import { invoiceBody } from "./invoice-out.ts";
import type { ApiRoute } from "./routes.ts";
import { requestSchemas } from "./schemas.ts";

/*
 * Versand melden (#4536): Ein anderes Programm hat die Rechnung verschickt und Haben erfährt davon. Gesetzt wird die
 * Markierung „als versendet“ (#4488); Haben sendet und bucht dabei nichts.
 */

const dispatchSchema = z
  .object({
    sentOn: versandMeldungSchema.shape.sentOn.describe("Tag, an dem die Rechnung zum Kunden ging; nicht in der Zukunft"),
    sentChannel: versandMeldungSchema.shape.sentChannel.describe("Weg: E-Mail, Post, persönlich oder sonstiges"),
  })
  .strict()
  .register(requestSchemas, { id: "InvoiceDispatchReport" });

/** Ein fehlendes, ungültiges oder künftiges Datum ist 422 am Feld sentOn, jeder andere Fehler der Eingabe 400 */
function meldung(request: ApiRequest): { data: VersandMeldung } | { failure: ApiResult } {
  const input = validate(dispatchSchema, request.body ?? {});
  if ("failure" in input) {
    const issues = issuesOnlyAt(input.failure, ["sentOn"]);
    return issues ? { failure: fail("unprocessable", `sentOn: ${issues[0]!.message}`, { issues }) } : input;
  }
  if (input.data.sentOn > request.today) {
    const message = "Das Datum darf nicht in der Zukunft liegen.";
    return { failure: fail("unprocessable", message, { issues: [{ path: "sentOn", message }] }) };
  }
  return input;
}

/** Setzt die Markierung wie in Haben, eine bestehende samt Notiz wird ersetzt; null = gelungen */
async function markieren(request: ApiRequest, invoiceId: string, { sentOn, sentChannel }: VersandMeldung): Promise<ApiResult | null> {
  try {
    await markDispatched(request.actor, { invoiceId, sentOn, channel: sentChannel }, request.today);
    return null;
  } catch (error) {
    if (error instanceof MarkierungError) return fail(error.code, error.message);
    throw error;
  }
}

async function invoiceHandler(request: ApiRequest): Promise<ApiResult> {
  const input = meldung(request);
  if ("failure" in input) return input.failure;
  const failure = await markieren(request, request.params.id!, input.data);
  if (failure) return failure;
  const body = await invoiceBody(request.params.id!, request);
  return body ? ok(body) : notFound("Rechnung nicht gefunden.");
}

/** Storno und Korrektur stehen nie als versendet da; erkennbar sind sie nur an der E-Rechnung in der Datei */
async function istStorno(row: OutgoingRow): Promise<boolean> {
  const file = { bytes: new Uint8Array(await loadFile(row.sha256)), filename: row.filename, mimeType: row.mimeType };
  const { art } = await foreignDeliveryCheck(file, row.angaben ?? null);
  return art === "storno" || art === "korrektur";
}

/**
 * Die Rechnung, die nicht aus diesem Eintrag entstand, nur dieselbe Datei hat (direkt hochgeladen). Eine in Haben mit Notiz
 * gesetzte Markierung bleibt stehen: Die Datei einzuliefern, darf sie nicht löschen.
 */
async function ueberDieDatei(request: ApiRequest, invoiceId: string, data: VersandMeldung): Promise<ApiResult | null> {
  const notiz = (await manualDispatchesFor([invoiceId])).get(invoiceId)?.note;
  return notiz ? fail("conflict", "Die Rechnung ist in Haben mit einer Notiz als versendet markiert.") : markieren(request, invoiceId, data);
}

/** Wartend merkt sich der Eintrag die Meldung, übernommen wirkt sie auf die Rechnung; null = gelungen */
async function amEintrag(request: ApiRequest, id: string, data: VersandMeldung): Promise<ApiResult | null> {
  const row = await outgoingEntry(id);
  if (!row) return notFound(ENTRY_NOT_FOUND);
  // Sonst markierte ein Token auch Rechnungen aus Postfach, Beleg und Upload und löschte deren Notiz
  if (row.herkunft !== "api") return fail("conflict", "Dieser Eintrag wurde nicht über die API eingeliefert.");
  if (row.invoiceId) return markieren(request, row.invoiceId, data);
  if (row.status === "verworfen") return fail("conflict", "Diese Datei wurde in Haben verworfen.");
  const vorhanden = await rechnungZurDatei(row.sha256);
  if (vorhanden) return ueberDieDatei(request, vorhanden, data);
  if (await istStorno(row)) return fail("unprocessable", "Ein Storno oder eine Korrektur lässt sich nicht als versendet markieren.");
  // Inzwischen übernommen oder verworfen: mit dem neuen Stand noch einmal
  if (!(await meldeVersandAusgang(request.actor, id, data))) return amEintrag(request, id, data);
  // Wurde dieselbe Datei währenddessen direkt hochgeladen, gibt es die Rechnung erst jetzt
  const inzwischen = await rechnungZurDatei(row.sha256);
  return inzwischen ? ueberDieDatei(request, inzwischen, data) : null;
}

async function entryHandler(request: ApiRequest): Promise<ApiResult> {
  const input = meldung(request);
  if ("failure" in input) return input.failure;
  const id = request.params.id!;
  const failure = await amEintrag(request, id, input.data);
  return failure ?? ok(await entryOut((await outgoingEntry(id))!, request.baseUrl));
}

const REPLACES = "Ein zweiter Aufruf ersetzt die Markierung, auch eine in Haben gesetzte samt Notiz. Haben sendet und bucht dabei nichts.";

export const DISPATCH_ROUTES: ApiRoute[] = [
  {
    method: "POST",
    path: "/rechnungen/{id}/versendet",
    scope: "rechnungen:versand-melden",
    tag: "Rechnungen",
    summary: "Rechnung als versendet markieren",
    description: `Für festgeschriebene Rechnungen, die ein anderes Programm verschickt hat. ${REPLACES}`,
    requestBody: "InvoiceDispatchReport",
    responses: { 200: { schema: "Invoice", description: "Die Rechnung mit der Markierung" } },
    errors: {
      409: "Die Rechnung ist ein Entwurf, oder für sie steht eine geplante E-Mail aus",
      422: "sentOn fehlt, ist kein Datum oder liegt in der Zukunft, Storno oder Korrektur, oder beim Umzug übernommen",
    },
    handler: invoiceHandler,
  },
  {
    method: "POST",
    path: "/rechnungen/extern/{id}/versendet",
    scope: "rechnungen:extern",
    tag: "Rechnungen",
    summary: "Eingelieferte Rechnung als versendet melden",
    description:
      "Wartet der Eintrag noch unter „Zu übernehmen“, merkt Haben sich die Meldung und markiert die Rechnung beim Übernehmen; " +
      `ist er übernommen, wirkt sie auf die Rechnung. ${REPLACES}`,
    requestBody: "InvoiceDispatchReport",
    responses: { 200: { schema: "ExternalInvoice", description: "Der Stand des Eintrags" } },
    errors: {
      409: "Der Eintrag wurde nicht über die API eingeliefert, die Datei wurde verworfen, direkt hochgeladen und dort mit Notiz markiert, oder für die Rechnung steht eine geplante E-Mail aus",
      422: "sentOn fehlt, ist kein Datum oder liegt in der Zukunft, oder Storno, Korrektur oder beim Umzug übernommen",
    },
    handler: entryHandler,
  },
];
