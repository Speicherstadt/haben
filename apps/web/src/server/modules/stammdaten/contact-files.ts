import { eq } from "drizzle-orm";
import { schema } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { unterlagen } from "../unterlagen/index.ts";
import { lockContacts } from "./contact-sperre.ts";

export class ContactFileError extends UserError {}

/** Unterlagen am Kontakt (#4066) */
export const {
  list: listContactFiles,
  load: loadContactFile,
  add: addContactFile,
  update: updateContactFile,
  remove: deleteContactFile,
} = unterlagen({
  tabelle: schema.contactFiles,
  spalte: "contactId",
  ort: "am Kontakt",
  fehler: (meldung) => new ContactFileError(meldung),
  async sperren(tx, contactId) {
    // Wartet auch auf ein laufendes Löschen des Kontakts (#3830)
    await lockContacts(tx, [contactId]);
    const [contact] = await tx.select({ id: schema.contacts.id }).from(schema.contacts).where(eq(schema.contacts.id, contactId));
    if (!contact) throw new ContactFileError("Kontakt nicht gefunden.");
  },
});
