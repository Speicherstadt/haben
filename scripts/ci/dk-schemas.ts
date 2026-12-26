/*
 * Lädt vor den Tests beide Schemas der DK in den Zwischenspeicher, wenn der Cache der CI sie noch nicht hat (Job test-teil
 * in ci.yml). Beide auf einmal, weil die zwei SEPA-Tests in verschiedenen Teilen laufen können und GitHub einen einmal
 * gespeicherten Cache nicht mehr ergänzt.
 */
import { DK_LASTSCHRIFT, DK_UEBERWEISUNG, loadVerifiedSchema } from "../../packages/core/src/sepa-test-schema.ts";

const fehlend = (
  await Promise.all([DK_UEBERWEISUNG, DK_LASTSCHRIFT].map(async ({ url, sha256 }) => ((await loadVerifiedSchema(url, sha256)) ? [] : [url])))
).flat();
for (const url of fehlend) console.error(`Schema der DK nicht geladen: ${url}`);
if (fehlend.length > 0) process.exit(1);
