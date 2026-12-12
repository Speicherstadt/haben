import { eq } from "drizzle-orm";
import { z } from "zod";
import { decrypt, encrypt } from "../../crypto.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";

/*
 * Anthropic-Schlüssel der KI-Auslesung aus Einstellungen › KI-Assistenten und API, für Instanzen ohne Zugriff auf die
 * Umgebungsvariablen (gehostet, NAS-Oberflächen). Ob er gilt, entscheidet extraction-config.ts › storedKeyApplies.
 */

/** Schlüssel der Anthropic-API beginnen mit sk-ant- (so legt die Anthropic Console sie an); geprüft wird nur die Form */
export const extractionKeySchema = z
  .string()
  .trim()
  .regex(/^sk-ant-[A-Za-z0-9_-]+$/, "Anthropic-API-Schlüssel muss mit sk-ant- beginnen und darf keine Leerzeichen enthalten.")
  .max(500);

export async function loadExtractionKey(): Promise<string | null> {
  const [row] = await db.select({ ciphertext: schema.extractionKey.ciphertext }).from(schema.extractionKey).where(eq(schema.extractionKey.id, 1));
  if (!row) return null;
  try {
    return new TextDecoder().decode(decrypt(row.ciphertext));
  } catch {
    // Mit einem anderen HABEN_ENCRYPTION_KEY verschlüsselt: gilt als nicht hinterlegt, der Inhaber trägt ihn neu ein
    return null;
  }
}

export async function saveExtractionKey(actor: string, input: string): Promise<void> {
  const values = { ciphertext: encrypt(new TextEncoder().encode(extractionKeySchema.parse(input))), updatedAt: new Date() };
  await withActor(actor, (tx) =>
    tx
      .insert(schema.extractionKey)
      .values({ id: 1, ...values })
      .onConflictDoUpdate({ target: schema.extractionKey.id, set: values }),
  );
}

export async function deleteExtractionKey(actor: string): Promise<void> {
  await withActor(actor, (tx) => tx.delete(schema.extractionKey).where(eq(schema.extractionKey.id, 1)));
}
