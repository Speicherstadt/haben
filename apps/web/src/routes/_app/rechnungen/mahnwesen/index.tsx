import { tabTitel } from "../../../../lib/tab-titel.ts";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { InvoiceTabs } from "../../../../components/InvoiceTabs.tsx";
import { MahnsperreDialog } from "../../../../components/MahnsperreDialog.tsx";
import { useBereichAktiv } from "../../../../lib/use-bereich.ts";
import { getOverdue } from "../../../../server/functions/dunning.ts";
import { AusgenommenListe, MahnListe, type OverdueItem } from "./-mahnwesen-liste.tsx";

export const Route = createFileRoute("/_app/rechnungen/mahnwesen/")({
  loader: () => getOverdue(),
  head: () => ({ meta: [{ title: tabTitel("Mahnwesen") }] }),
  component: DunningPage,
});

function DunningPage() {
  const { items, today } = Route.useLoaderData();
  const mahnwesen = useBereichAktiv("mahnwesen");
  const [holding, setHolding] = useState<OverdueItem | null>(null);
  const offen = items.filter((invoice) => !invoice.hold);
  const ausgenommen = items.filter((invoice) => invoice.hold);
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">
            <Link to="/rechnungen">Rechnungen</Link> › Mahnwesen
          </div>
          <h1>Mahnwesen</h1>
        </div>
      </div>
      <InvoiceTabs />
      <section className="card" aria-label="Überfällige Rechnungen">
        {offen.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            {ausgenommen.length > 0
              ? "Keine weiteren überfälligen Rechnungen zum Mahnen."
              : "Keine überfälligen Rechnungen. Ob eine Rechnung bezahlt ist, ergibt sich aus den Zuordnungen im Bankabgleich."}
          </p>
        ) : (
          <MahnListe items={offen} today={today} mahnwesen={mahnwesen} onHold={setHolding} />
        )}
      </section>
      {ausgenommen.length > 0 && <AusgenommenListe items={ausgenommen} today={today} mahnwesen={mahnwesen} />}
      {holding && <MahnsperreDialog invoice={holding} onClose={() => setHolding(null)} />}
      <p className="small muted">
        Mahngebühr, Frist und Basiszinssatz stellst du in den{" "}
        <Link to="/einstellungen" search={{ bereich: "firma" }} hash="company-dunning">
          Einstellungen
        </Link>{" "}
        ein.
      </p>
    </>
  );
}
