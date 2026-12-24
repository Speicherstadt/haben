import { inCents } from "@haben/core";
import { z } from "zod";
import { auszugAnlegenSchema, auszugDateiProblem, auszugEinliefern, auszugKonto, auszugMitKonto } from "../bank/index.ts";
import { fail, fileProblemFailure, MAX_DOCUMENT_MB, notFound, ok, UPLOAD_LIMIT, validate, type ApiRequest, type ApiResult } from "./http.ts";
import type { ApiRoute } from "./routes.ts";
import { CENTS, isoDate, requestSchemas, responseSchemas, timestamp } from "./schemas.ts";

/*
 * Kontoauszüge über die REST-API (#3867): Ein Skript, das die PDFs der Bank ablegt, lädt sie hier hoch. Es entsteht nur
 * ein Entwurf ohne Umsätze, mit denselben Prüfungen wie beim Hochladen unter Bank › Kontoauszüge (bank/kontoauszug.ts).
 * Umsätze wählen, Festschreiben, Stornieren, Ändern und Löschen bleiben in Haben und haben keine Route.
 */

/** Beträge kommen im Formular als Text; leer gilt wie nicht angegeben */
const saldo = (was: string) =>
  z
    .string()
    .trim()
    .regex(/^(-?\d{1,12})?$/, `${was} bitte in ganzen Cent, z. B. 123456 für 1.234,56 €.`)
    .optional()
    .describe(`${was} laut Auszug, optional. ${CENTS}`);

const uploadSchema = z
  .object({
    datei: z
      .file({ error: "Die Datei fehlt: bitte im Feld datei mitschicken." })
      .describe(`Der Kontoauszug als PDF, JPEG oder PNG, höchstens ${MAX_DOCUMENT_MB} MB; Haben erkennt den Typ am Inhalt und liest aus der Datei nichts`),
    iban: z
      .string()
      .trim()
      .min(1)
      .max(50)
      // Leerraum jeder Art zwischen den Blöcken, auch geschützter aus Kopieren und Einfügen; normalizeIban nimmt ihn heraus
      .regex(/^[A-Za-z0-9\s]*$/, "Die IBAN besteht aus Buchstaben und Ziffern.")
      .optional()
      .describe("IBAN des Kontos in Haben, mit oder ohne Leerzeichen; statt dessen bankAccountId"),
    bankAccountId: z
      .uuid()
      .optional()
      .describe("Kennung des Kontos in Haben, für Konten ohne IBAN; sie steht in der Adresse von Bank › Kontoauszüge hinter konto="),
    periodFrom: isoDate.describe("Erster Tag des Auszugs"),
    periodTo: isoDate.describe("Letzter Tag des Auszugs; nicht in der Zukunft"),
    number: z.string().optional().describe("Nummer des Auszugs, wie die Bank sie nennt, etwa 11/2026; höchstens 100 Zeichen"),
    openingBalance: saldo("Anfangssaldo"),
    closingBalance: saldo("Endsaldo"),
  })
  .strict()
  .refine((d) => (d.iban === undefined) !== (d.bankAccountId === undefined), {
    message: "Das Konto bitte mit iban oder bankAccountId nennen, nicht mit beidem.",
    path: ["iban"],
  })
  .register(requestSchemas, { id: "BankStatementUpload" });

export const bankStatementSchema = z
  .object({
    id: z.uuid(),
    bankAccountId: z.uuid().describe("Das Konto in Haben"),
    accountName: z.string().describe("Name des Kontos in Haben"),
    iban: z.string().nullable().describe("IBAN des Kontos; null bei einem Konto ohne IBAN"),
    filename: z.string().describe("Dateiname ohne Pfad"),
    mimeType: z.string().describe("Am Inhalt erkannter Typ der Datei"),
    sha256: z.string().describe("SHA-256 der Datei, hexadezimal; dieselbe Datei steht nur auf einem nicht stornierten Auszug"),
    periodFrom: isoDate,
    periodTo: isoDate,
    number: z.string().describe("Nummer des Auszugs; leer ohne Nummer"),
    openingBalance: inCents(z.number().int()).nullable().describe(`Anfangssaldo. ${CENTS}`),
    closingBalance: inCents(z.number().int()).nullable().describe(`Endsaldo. ${CENTS}`),
    locked: z.boolean().describe("false: Entwurf; true: in Haben festgeschrieben"),
    createdAt: timestamp,
    url: z.url().describe("Die Kontoauszüge dieses Kontos in Haben; dort werden Umsätze gewählt und der Auszug festgeschrieben"),
  })
  .register(responseSchemas, { id: "BankStatement" });

const ACCOUNT_NOT_FOUND = "Dieses Konto gibt es in Haben nicht, oder es ist ausgeschlossen. Die Konten stehen unter Bank.";

const cents = (text: string | undefined) => (text ? Number(text) : null);

async function statementOut(id: string, baseUrl: string): Promise<z.output<typeof bankStatementSchema> | null> {
  const auszug = await auszugMitKonto(id);
  if (!auszug) return null;
  const { lockedAt, createdAt, ...rest } = auszug;
  return { ...rest, locked: lockedAt !== null, createdAt: createdAt.toISOString(), url: `${baseUrl}/bank/auszuege?konto=${auszug.bankAccountId}` };
}

/** Legt den Entwurf an wie der Dialog in Haben, nur ohne Umsätze; dieselbe Datei noch einmal liefert den vorhandenen Auszug mit 200 */
async function uploadHandler(request: ApiRequest): Promise<ApiResult> {
  const input = validate(uploadSchema, request.body);
  if ("failure" in input) return input.failure;
  const { datei, iban, bankAccountId, openingBalance, closingBalance, ...eingabe } = input.data;
  const konto = await auszugKonto(iban !== undefined ? { iban } : { bankAccountId: bankAccountId! });
  if (!konto) return notFound(ACCOUNT_NOT_FOUND);
  const angaben = validate(auszugAnlegenSchema, {
    ...eingabe,
    bankAccountId: konto.id,
    openingBalance: cents(openingBalance),
    closingBalance: cents(closingBalance),
    transactionIds: [],
  });
  if ("failure" in angaben) return angaben.failure;
  // Bun liefert bei leerem Dateinamen im Formular undefined, nicht ""
  const file = { bytes: new Uint8Array(await datei.arrayBuffer()), filename: datei.name || "Kontoauszug" };
  const problem = auszugDateiProblem(file);
  if (problem) return fileProblemFailure(problem, "datei");
  const ergebnis = await auszugEinliefern(request.actor, angaben.data, file);
  if (ergebnis.status === "anderes_konto") {
    return fail("conflict", "Diese Datei ist schon als Kontoauszug eines anderen Kontos hochgeladen.", { existingId: ergebnis.id });
  }
  // Löscht jemand den Entwurf gleich wieder, ist er weg: 404 statt eines Absturzes
  const auszug = await statementOut(ergebnis.id, request.baseUrl);
  if (!auszug) return notFound("Den Kontoauszug gibt es nicht mehr.");
  return ok(auszug, ergebnis.status === "angelegt" ? 201 : 200);
}

export const STATEMENT_ROUTES: ApiRoute[] = [
  {
    method: "POST",
    path: "/kontoauszuege",
    scope: "kontoauszuege:anlegen",
    tag: "Bank",
    summary: "Kontoauszug hochladen",
    description:
      "Legt den Kontoauszug der Bank als Entwurf an, wie das Hochladen unter Bank › Kontoauszüge, mit denselben Prüfungen. Der Entwurf beginnt ohne Umsätze: " +
      "Öffnest du ihn in Haben, sind die Umsätze im Zeitraum vorgewählt, auch die erst später abgerufenen; gespeichert sind sie erst mit dem Speichern dort. Umsätze wählen, Festschreiben, Stornieren, Ändern und Löschen gehen nur in Haben. " +
      "Dieselbe Datei noch einmal gibt den vorhandenen Auszug unverändert mit 200 zurück, auch wenn er inzwischen festgeschrieben ist; " +
      "ein storniertes Exemplar zählt nicht.",
    requestBody: "BankStatementUpload",
    multipart: { limit: UPLOAD_LIMIT, fields: ["datei"], mediaTypes: ["application/pdf", "image/jpeg", "image/png"], formats: "PDF, JPEG oder PNG" },
    responses: {
      201: { schema: "BankStatement", description: "Entwurf angelegt" },
      200: { schema: "BankStatement", description: "Diese Datei ist schon als Kontoauszug dieses Kontos hochgeladen; er bleibt, wie er ist" },
    },
    errors: {
      404: "Das Konto (iban oder bankAccountId) gibt es in Haben nicht, oder es ist ausgeschlossen",
      409: "Dieselbe Datei ist schon als Kontoauszug eines anderen Kontos hochgeladen; existingId nennt ihn",
      422: "Der Zeitraum endet in der Zukunft",
    },
    handler: uploadHandler,
  },
];
