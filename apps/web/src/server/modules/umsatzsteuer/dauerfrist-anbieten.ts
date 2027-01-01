import type { DauerfristSetting, VatFrequency, VatPeriod } from "@haben/core";
import { eq } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";

/*
 * Hinweis auf die Dauerfristverlängerung (#4345): ein Angebot auf der Seite Umsatzsteuer, keine Aufgabe. Gesendet wird nur
 * in der Karte der Dauerfristverlängerung.
 */

/** Abgabearten, für die es eine Verlängerung gibt; je Abgabeart lässt sich der Hinweis einmal abstellen */
export type DauerfristAbgabeart = Exclude<VatFrequency, "keine">;

/**
 * Lohnt der Hinweis? Nur solange ein Antrag im Jahr noch geht (`beginn`) und nie eine Verlängerung eingetragen war. Auch eine
 * beendete zählt: Wer sie zurückgenommen hat oder wem das Finanzamt sie widerrufen hat, bekommt sie nicht neu angeboten.
 */
export async function dauerfristAnbieten(settings: readonly DauerfristSetting[], beginn: VatPeriod | null, frequency: VatFrequency): Promise<boolean> {
  if (settings.length > 0 || !beginn || frequency === "keine") return false;
  const d = schema.vatExtensionDismissals;
  const abgelehnt = await db.select({ id: d.id }).from(d).where(eq(d.frequency, frequency));
  return abgelehnt.length === 0;
}

/** „Nicht mehr vorschlagen“, für diese Abgabeart; ein zweites Mal ändert nichts */
export async function dauerfristNichtAnbieten(actor: string, frequency: DauerfristAbgabeart): Promise<void> {
  await withActor(actor, async (tx) => {
    await tx.insert(schema.vatExtensionDismissals).values({ frequency }).onConflictDoNothing();
  });
}
