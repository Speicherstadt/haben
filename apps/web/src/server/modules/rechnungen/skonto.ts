import { MAX_SKONTO_STUFEN, SKONTO_STUFEN_MAX_MESSAGE, skontoStufeSchema } from "@haben/core";
import { z } from "zod";

/**
 * Skonto eines Rechnungsentwurfs, ohne Angabe keins. Eigene Datei ohne weitere Abhängigkeiten wie draft-line.ts, damit
 * die Schemas von Rechnung und wiederkehrender Rechnung sie beim Laden nutzen können.
 */
export const draftSkontoSchema = z.array(z.object(skontoStufeSchema.shape)).max(MAX_SKONTO_STUFEN, SKONTO_STUFEN_MAX_MESSAGE).default([]);
