import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { withActor } from "../../db/actor.ts";
import { env } from "../../env.ts";
import { UserError } from "../../errors.ts";

/** Die Servervorgabe bleibt für vorhandene Installationen maßgeblich; nie auf ein anderes Konto ausweichen. */
export async function ebayEmpfangsverbindung() {
  const verbindungen = await db
    .select()
    .from(schema.pspConnections)
    .where(eq(schema.pspConnections.provider, "ebay"))
    .orderBy(schema.pspConnections.name, schema.pspConnections.id);
  const [wahl] = await db.select().from(schema.ebayDeletionSettings).where(eq(schema.ebayDeletionSettings.id, 1));
  const vorgabe = env().EBAY_DELETION_CONNECTION_ID?.toLowerCase();
  const quelle = vorgabe ? "server" : wahl ? "auswahl" : "automatisch";
  const id = vorgabe ?? (wahl ? wahl.connectionId : verbindungen.length === 1 ? verbindungen[0]!.id : null);
  return { quelle, verbindung: verbindungen.find((v) => v.id === id) ?? null, verbindungen };
}

export async function ebayEmpfangEinrichtung() {
  const { quelle, verbindung, verbindungen } = await ebayEmpfangsverbindung();
  const e = env();
  return {
    sichtbar: Boolean(verbindungen.length || e.EBAY_DELETION_URL || e.EBAY_DELETION_TOKEN || e.EBAY_DELETION_SETUP || e.EBAY_DELETION_CONNECTION_ID),
    serverVorgabe: quelle === "server",
    automatisch: quelle === "automatisch",
    verbindungId: verbindung?.id ?? null,
    verbindungName: verbindung?.name ?? null,
    verbindungen: verbindungen.map((v) => ({ id: v.id, name: v.name, sandbox: (v.config as { sandbox?: boolean }).sandbox === true })),
    adresseFehlt: !e.EBAY_DELETION_URL || !e.EBAY_DELETION_TOKEN,
    einrichtungsmodus: Boolean(e.EBAY_DELETION_SETUP),
    eingerichtet: Boolean(e.EBAY_DELETION_URL && e.EBAY_DELETION_TOKEN && !e.EBAY_DELETION_SETUP && verbindung),
  };
}

export async function waehleEbayEmpfangsverbindung(actor: string, id: string) {
  if (env().EBAY_DELETION_CONNECTION_ID) throw new UserError("Die Empfangsverbindung ist in der Serverkonfiguration festgelegt.");
  await withActor(actor, async (tx) => {
    const [row] = await tx.select({ provider: schema.pspConnections.provider }).from(schema.pspConnections).where(eq(schema.pspConnections.id, id));
    if (row?.provider !== "ebay") throw new UserError("Bitte eine vorhandene eBay-Verbindung wählen.");
    await tx
      .insert(schema.ebayDeletionSettings)
      .values({ id: 1, connectionId: id })
      .onConflictDoUpdate({ target: schema.ebayDeletionSettings.id, set: { connectionId: id } });
  });
}
