import { normalizeTelefon, telefonProblem } from "@haben/core";
import { mapMocoCompany, mapMocoPerson, type MocoClient } from "@haben/import";
import { and, eq, isNull, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { schema } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { contactPersonInputSchema, insertContactPerson } from "../stammdaten/index.ts";
import type { Save } from "./umzug-lauf.ts";

/*
 * Firmen und Ansprechpartner aus MOCO beim Abruf (moco.ts), wie bei FastBill: neu anlegen, über den Namen verknüpfen oder
 * die Rolle ergänzen. Die eigene Firma (intern) bleibt draußen. Ein Telefon, das das Kontaktformular ablehnen würde, bleibt leer.
 */

const validPhone = (value: string) => (value && telefonProblem(value) === null ? normalizeTelefon(value) : "");

export async function importMocoCompanies(actor: string, client: MocoClient, progress: LexofficeImportProgress, save: Save) {
  for await (const raw of client.companies()) {
    if (raw.intern === true) continue;
    const contact = mapMocoCompany(raw);
    await withActor(actor, async (tx) => {
      const roles = contact.isSupplier ? { isSupplier: true } : { isCustomer: true };
      const [known] = await tx.select({ id: schema.contacts.id }).from(schema.contacts).where(eq(schema.contacts.mocoId, contact.mocoId));
      if (known) {
        await tx.update(schema.contacts).set(roles).where(eq(schema.contacts.id, known.id));
        return;
      }
      const [sameName] = await tx
        .select({ id: schema.contacts.id })
        .from(schema.contacts)
        .where(and(isNull(schema.contacts.mocoId), sql`lower(${schema.contacts.name}) = lower(${contact.name})`))
        .limit(1);
      if (sameName) {
        // Rollen nur ergänzen, nie wegnehmen
        await tx
          .update(schema.contacts)
          .set({ mocoId: contact.mocoId, ...roles })
          .where(eq(schema.contacts.id, sameName.id));
        progress.contactsLinked += 1;
        return;
      }
      const { mocoId, name, isCustomer, isSupplier, kundennummer, adresszusatz, strasse, plz, ort, land, email, ustId } = contact;
      await tx.insert(schema.contacts).values({
        ...{ mocoId, name, isCustomer, isSupplier, kundennummer, adresszusatz, strasse, plz, ort, land, email, ustId },
        telefon: validPhone(contact.telefon),
        archivedAt: contact.archived ? new Date() : null,
      });
      progress.contacts += 1;
    });
    await save();
  }
  await importMocoPeople(actor, client, save);
}

/** Ansprechpartner an der Firma; eine Person mit gleichem Namen kommt nicht doppelt, ohne bekannte Firma bleibt sie weg */
async function importMocoPeople(actor: string, client: MocoClient, save: Save) {
  for await (const raw of client.people()) {
    const person = mapMocoPerson(raw);
    if (!person) continue;
    await withActor(actor, async (tx) => {
      const [contact] = await tx.select({ id: schema.contacts.id }).from(schema.contacts).where(eq(schema.contacts.mocoId, person.companyId));
      if (!contact) return;
      const p = schema.contactPersons;
      const [same] = await tx
        .select({ id: p.id })
        .from(p)
        .where(and(eq(p.contactId, contact.id), sql`lower(${p.name}) = lower(${person.name})`))
        .limit(1);
      if (same) return;
      const fields = { name: person.name, email: person.email, telefon: validPhone(person.telefon), funktion: person.funktion };
      // Lehnt das Formular die E-Mail ab, kommt die Person ohne sie; scheitert auch das, bleibt sie weg
      const input = contactPersonInputSchema.safeParse(fields).success ? fields : { ...fields, email: "" };
      if (!contactPersonInputSchema.safeParse(input).success) return;
      await insertContactPerson(tx, actor, contact.id, input);
    });
    await save();
  }
}
