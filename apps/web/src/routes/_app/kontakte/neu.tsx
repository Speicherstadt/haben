import { tabTitel } from "../../../lib/tab-titel.ts";
import { createFileRoute } from "@tanstack/react-router";
import { ContactForm } from "../../../components/ContactForm.tsx";
import { getBankverbindungAuswahl } from "../../../server/functions/bankverbindungen.ts";
import { getMarkenprofilAuswahl } from "../../../server/functions/markenprofile.ts";
import { getCustomerNumbering, getKleinunternehmer } from "../../../server/functions/company.ts";

export const Route = createFileRoute("/_app/kontakte/neu")({
  loader: async () => {
    const [numbering, bankverbindungen, markenprofile, kleinunternehmer] = await Promise.all([
      getCustomerNumbering(),
      getBankverbindungAuswahl(),
      getMarkenprofilAuswahl(),
      getKleinunternehmer(),
    ]);
    return { ...numbering, bankverbindungen, markenprofile, kleinunternehmer };
  },
  head: () => ({ meta: [{ title: tabTitel("Neuer Kontakt") }] }),
  component: NewContactPage,
});

function NewContactPage() {
  const { preview, bankverbindungen, markenprofile, kleinunternehmer } = Route.useLoaderData();
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Kontakte</div>
          <h1>Neuer Kontakt</h1>
        </div>
      </div>
      <ContactForm contact={null} nextNumber={preview} bankverbindungen={bankverbindungen} markenprofile={markenprofile} kleinunternehmer={kleinunternehmer} />
    </>
  );
}
