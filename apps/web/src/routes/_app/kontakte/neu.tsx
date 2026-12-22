import { tabTitel } from "../../../lib/tab-titel.ts";
import { createFileRoute } from "@tanstack/react-router";
import { ContactForm } from "../../../components/ContactForm.tsx";
import { getBankverbindungAuswahl } from "../../../server/functions/bankverbindungen.ts";
import { getCustomerNumbering, getKleinunternehmer } from "../../../server/functions/company.ts";
import { getTags } from "../../../server/functions/tags.ts";

export const Route = createFileRoute("/_app/kontakte/neu")({
  loader: async () => {
    const [numbering, bankverbindungen, kleinunternehmer, tags] = await Promise.all([
      getCustomerNumbering(),
      getBankverbindungAuswahl(),
      getKleinunternehmer(),
      getTags(),
    ]);
    return { ...numbering, bankverbindungen, kleinunternehmer, tags };
  },
  head: () => ({ meta: [{ title: tabTitel("Neuer Kontakt") }] }),
  component: NewContactPage,
});

function NewContactPage() {
  const { preview, bankverbindungen, kleinunternehmer, tags } = Route.useLoaderData();
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Kontakte</div>
          <h1>Neuer Kontakt</h1>
        </div>
      </div>
      <ContactForm
        contact={null}
        nextNumber={preview}
        bankverbindungen={bankverbindungen}
        kleinunternehmer={kleinunternehmer}
        tags={{ options: tags, initial: [] }}
      />
    </>
  );
}
