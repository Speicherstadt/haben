import { type BelegUmsaetze, belegUmsaetze, documentOpen, suggestDirectBooking } from "@haben/core";
import { eq } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { ownAccounts } from "./accounts.ts";
import { documentPayees, ibanDecisions, payeeIbans } from "./document-payees.ts";
import { openItems } from "./offene-posten.ts";
import { offeneMitBetrag } from "./transaction-list.ts";
import { vorschlagsverteilung } from "./vorschlaege-verteilen.ts";

/** Was gerade im Formular steht, auch ungespeichert; `gross` ist der gezahlte Betrag in Euro */
export interface BelegEingaben {
  id: string;
  supplierName: string;
  supplierContactId: string | null;
  invoiceNumber: string;
  documentDate: string;
  dueDate: string | null;
  gross: number;
  payment: "bank" | "privat" | "kasse";
}

/** Ein Umsatz am Beleg, nur was die Seite zeigt */
interface UmsatzAmBeleg {
  id: string;
  bookingDate: string;
  amount: number;
  counterpartyName: string;
  kontoId: string;
  konto: string;
}

const KEINE: BelegUmsaetze<UmsatzAmBeleg> = { treffer: [], belegdatum: null };

/**
 * Ganz offene Umsätze, die zu einem noch nicht gebuchten Beleg passen (#3876), nur lesend. Was der Bankabgleich einem
 * gebuchten Beleg oder einer Rechnung vorschlägt oder als Geldtransit erkennt, fehlt: Sonst widersprächen sich die Seiten.
 */
export async function umsaetzeZumBeleg(eingaben: BelegEingaben): Promise<BelegUmsaetze<UmsatzAmBeleg>> {
  const { id, payment } = eingaben;
  const [doc] = await db.select({ status: schema.documents.status }).from(schema.documents).where(eq(schema.documents.id, id));
  const open = documentOpen(eingaben.gross, 0);
  if (doc?.status !== "neu" || open === 0) return KEINE;
  const own = await ownAccounts();
  const konten = new Map(own.map((konto) => [konto.id, konto]));
  const offene = (await offeneMitBetrag([open])).filter((umsatz) => {
    const konto = konten.get(umsatz.bankAccountId);
    if (!konto || umsatz.open !== umsatz.amount) return false;
    // Vom privaten Konto bezahlt ist privat bezahlt, kein Widerspruch zur Angabe
    if (payment !== "bank" && konto.purpose === "privat") return false;
    return suggestDirectBooking(umsatz, konto, own)?.kind !== "geldtransit";
  });
  if (offene.length === 0) return KEINE;
  const vergeben = await vorschlagsverteilung(await openItems(), own)(offene);
  const { treffer, belegdatum } = belegUmsaetze(
    {
      type: "document",
      id,
      number: eingaben.invoiceNumber,
      date: eingaben.documentDate,
      dueDate: eingaben.dueDate,
      open,
      partyName: eingaben.supplierName,
      partyIbans: await ibansDesLieferanten(id, eingaben.supplierContactId),
    },
    offene.filter((umsatz) => !vergeben.get(umsatz.id)?.length),
    payment,
  );
  return {
    belegdatum,
    treffer: treffer.map(({ umsatz, ...rest }) => ({
      ...rest,
      umsatz: {
        id: umsatz.id,
        bookingDate: umsatz.bookingDate,
        amount: umsatz.amount,
        counterpartyName: umsatz.counterpartyName,
        kontoId: umsatz.bankAccountId,
        konto: konten.get(umsatz.bankAccountId)!.name,
      },
    })),
  };
}

/** Wie im Bankabgleich (`payeeIbans`), mit dem Kontakt aus dem Formular statt dem gespeicherten */
async function ibansDesLieferanten(id: string, contactId: string | null): Promise<string[]> {
  const payee = (await documentPayees([id])).get(id);
  if (!payee) return [];
  const [kontakt] = contactId ? await db.select({ iban: schema.contacts.iban }).from(schema.contacts).where(eq(schema.contacts.id, contactId)) : [];
  return payeeIbans({ ...payee, contactIban: kontakt?.iban || null }, (await ibanDecisions([id])).get(id) ?? []);
}
