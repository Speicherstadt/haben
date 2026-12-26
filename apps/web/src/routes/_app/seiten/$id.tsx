import { tabTitel } from "../../../lib/tab-titel.ts";
import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { type EigeneSeiteNav, vomBetreiber } from "../../../lib/navigation.ts";
import { NewTabLink } from "../../../components/NewTabLink.tsx";

/**
 * Eigene Seite (#199): zeigt eine Seite außerhalb von Haben im Rahmen, etwa eine Bestellübersicht aus n8n.
 *
 * `sandbox` erlaubt, was solche Seiten brauchen: Skripte, Formulare, ihre eigene Herkunft (für ihre Anmeldung),
 * Fenster und Downloads (etwa ein Etikett als PDF) und Dialoge (auch `print()`). Nicht erlaubt ist, das Fenster von
 * Haben wegzunavigieren (allow-top-navigation fehlt). Haben ergänzt kein Token und unterdrückt den Referrer.
 * Die Regeln des Browsers für Cookies gelten auch im Rahmen (docs/eigene-seiten.md).
 */
const SANDBOX = "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals";

export const Route = createFileRoute("/_app/seiten/$id")({
  loader: ({ context, params }) => {
    const page = context.eigeneSeiten.find((eintrag) => eintrag.id === params.id && (eintrag.openMode === "frame" || eintrag.blocked));
    if (!page) throw notFound();
    return page;
  },
  head: ({ loaderData }) => ({ meta: [{ title: tabTitel(loaderData?.name ?? "Eigene Seite") }] }),
  component: CustomPage,
});

function CustomPage() {
  const page = Route.useLoaderData();
  const { user } = Route.useRouteContext();
  return (
    <>
      <div className="page-head">
        <div>
          {user.role === "inhaber" && (
            <div className="eyebrow">
              <Link to="/einstellungen" search={{ bereich: "seiten" }}>
                Eigene Seiten
              </Link>
            </div>
          )}
          <h1>{page.name}</h1>
        </div>
        {!page.blocked && (
          <div className="actions">
            <NewTabLink href={page.url} className="btn">
              In neuem Tab öffnen
            </NewTabLink>
          </div>
        )}
      </div>
      {/* key: beim Wechsel zwischen zwei eigenen Seiten einen neuen Rahmen, sonst bliebe der Verlauf der alten Seite darin */}
      {page.blocked ? (
        <BlockedHint page={page} />
      ) : (
        <iframe key={page.id} className="custom-page-frame" src={page.url} title={page.name} sandbox={SANDBOX} referrerPolicy="no-referrer" />
      )}
    </>
  );
}

/** Statt der Seite, wenn sie auf dem Hostnamen von Haben liegt (lib/seiten-url.ts) */
function BlockedHint({ page }: { page: EigeneSeiteNav }) {
  return (
    <div className="banner banner-warn" style={{ maxWidth: 760 }}>
      <span>
        Haben öffnet diese Seite nicht mehr: Sie liegt auf demselben Hostnamen wie Haben, und der Browser würde ihr das Sitzungscookie von Haben mitschicken.
        Gib ihr einen eigenen Hostnamen, etwa eine Subdomain, und{" "}
        {vomBetreiber(page) ? (
          "lass den Link vom Betreiber ändern."
        ) : (
          <>
            ändere die Adresse unter{" "}
            <Link to="/einstellungen" search={{ bereich: "seiten" }}>
              Einstellungen › Eigene Seiten
            </Link>
            .
          </>
        )}
      </span>
    </div>
  );
}
