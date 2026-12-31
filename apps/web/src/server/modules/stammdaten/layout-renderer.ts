import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createRenderClient, RenderLimitError, renderBilder, type Letterhead, type RenderFont, type RenderJob } from "@haben/dokumente";
import { env } from "../../env.ts";

/*
 * Ein Render-Prozess für die Vorschau der Editoren und eigene Layouts; die eingebauten setzt ein weiterer (satz.ts in
 * packages/dokumente). Er bekommt nichts aus der Umgebung der App und kein Netz (render-client.ts in packages/dokumente).
 */

export const layoutRenderer = createRenderClient();

/** Warum die Vorschau eines eingebauten Layouts fehlt: Zeit oder Speicher reichten nicht, sonst nur, dass das PDF nicht betroffen ist */
export const vorschauGrund = (error: unknown): string => (error instanceof RenderLimitError ? error.message : "Das PDF ist davon nicht betroffen.");

/** Eigener, sonst leerer Ordner je Layout als Projektwurzel; Quelltext, Logo und Briefpapier kommen nur über den Speicher */
export async function layoutWorkspace(id: string): Promise<string> {
  const dir = join(resolve(env().DOCUMENTS_DIR), "vorlagen", id);
  await mkdir(dir, { recursive: true });
  return dir;
}

export const MAIN_FILE = "vorlage.typ";

/** Auftrag für ein eigenes Layout: Quelltext als Hauptdatei, die Bilder unter den Namen aus den Daten, die eigenen Schriften */
export async function customLayoutJob(
  layout: { id: string; source: string },
  data: object,
  letterhead: Letterhead,
  /** Die eigenen Schriften aus fontsForRender (schriften.ts); die Prüfung vor dem Löschen einer Schrift lässt sie weg */
  fonts: RenderFont[],
): Promise<RenderJob> {
  const workspace = await layoutWorkspace(layout.id);
  const files = [{ name: MAIN_FILE, base64: Buffer.from(layout.source, "utf8").toString("base64") }, ...renderBilder(letterhead)];
  return { workspace, main: join(workspace, MAIN_FILE), data, files, fonts };
}

/** Daten für die Version des Feldvertrags, für die ein Layout geschrieben ist; heute gibt es nur Version 1 */
export function dataForVersion(version: number, data: object): object {
  if (version === 1) return data;
  throw new Error(`Für Version ${version} des Feldvertrags gibt es keinen Adapter.`);
}
