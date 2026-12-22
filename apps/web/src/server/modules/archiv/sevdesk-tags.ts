import { desc, eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { legacyTagsByObject } from "./sevdesk-zusatzdaten.ts";
import { importLegacyContactTags, writeLegacyContactTags } from "./umzug-tags.ts";

/*
 * Tags aus sevDesk an die Kontakte (#2377), gelesen aus dem Archiv (sevdesk_list_snapshots), nicht über die API. So bekommen
 * auch Umzüge ihre Tags, die fertig waren, bevor Haben Tags hatte, selbst wenn das Konto in sevDesk gekündigt ist.
 */

const CONTACT = "Contact/";
const ACTOR = "system:sevdesk-tags";

/** Tag-Namen je Kennung des Kontakts in sevDesk */
async function legacyContactTags(): Promise<Map<string, string[]>> {
  const byObject = await legacyTagsByObject();
  return new Map([...byObject].flatMap(([key, names]) => (key.startsWith(CONTACT) ? [[key.slice(CONTACT.length), names] as const] : [])));
}

/** Schritt des Umzugs, nach dem Abruf der Listen ins Archiv */
export const importSevdeskContactTags = (actor: string, progress: LexofficeImportProgress) =>
  importLegacyContactTags(actor, "sevdesk", legacyContactTags, progress);

/**
 * Einmal nach dem Start: holt den Schritt für einen Umzug nach, der ihn noch nicht kannte oder davor abbrach. Ob er lief,
 * steht am letzten Lauf (`contactTags`); ein laufender macht ihn selbst.
 */
export async function catchUpSevdeskContactTags(): Promise<void> {
  const imports = schema.lexofficeImports;
  const [run] = await db
    .select({ id: imports.id, status: imports.status, progress: imports.progress })
    .from(imports)
    .where(eq(imports.source, "sevdesk"))
    .orderBy(desc(imports.startedAt))
    .limit(1);
  if (!run || run.status === "laeuft" || run.progress.contactTags !== undefined) return;
  const tags = await legacyContactTags();
  if (tags.size === 0) return;
  const progress = structuredClone(run.progress);
  await withActor(ACTOR, async (tx) => {
    await writeLegacyContactTags(tx, "sevdesk", tags, progress);
    await tx.update(imports).set({ progress }).where(eq(imports.id, run.id));
  });
}
