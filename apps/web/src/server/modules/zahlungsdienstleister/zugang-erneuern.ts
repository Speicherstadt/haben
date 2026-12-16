import { eq } from "drizzle-orm";
import { decrypt, encrypt } from "../../crypto.ts";
import { withActor } from "../../db/actor.ts";
import { schema } from "../../db/index.ts";
import { adapterFuer } from "./anbieter.ts";

/** Token und Schlüssel unter Zeilensperre erneuern: parallele Server überschreiben keine neueren Zugangsdaten. */
export async function erneuereZugang(actor: string, id: string, now: Date) {
  return withActor(actor, async (tx) => {
    const [row] = await tx.select().from(schema.pspConnections).where(eq(schema.pspConnections.id, id)).for("update");
    if (!row) throw new Error("Die Verbindung gibt es nicht mehr.");
    const adapter = adapterFuer(row.provider)!;
    const zugang = adapter.zugangLesen(decrypt(row.ciphertext).toString("utf8"));
    if (!adapter.zugangErneuern) return zugang;
    const result = await adapter.zugangErneuern(zugang, adapter.configSchema.parse(row.config), now);
    if (JSON.stringify(result.zugang) !== JSON.stringify(zugang) || row.zugangGueltigBis?.getTime() !== result.gueltigBis.getTime()) {
      await tx
        .update(schema.pspConnections)
        .set({ ciphertext: encrypt(Buffer.from(JSON.stringify(result.zugang))), zugangGueltigBis: result.gueltigBis, updatedAt: now })
        .where(eq(schema.pspConnections.id, id));
    }
    return result.zugang;
  });
}
