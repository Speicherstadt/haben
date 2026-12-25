import { FORM01_ZEILEN, FORM43_ZEILEN, planMonate, planZeileSchluessel, VON_HAND_AUSGENOMMEN, wirtschaftsjahr, type PlanZeile } from "@haben/core";
import { Link, createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { z } from "zod/mini";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { NoticeBanner } from "../../components/NoticeBanner.tsx";
import { PlanAusgenommen } from "../../components/PlanAusgenommen.tsx";
import { PlanTabelle } from "../../components/PlanTabelle.tsx";
import { PlanVorgaben } from "../../components/PlanVorgaben.tsx";
import { JahrAuswahl, Zeitraumwahl } from "../../components/Zeitraumwahl.tsx";
import { formatDate } from "../../lib/format.ts";
import { ERSTES_JAHR, jahrText, KALENDERJAHR, LETZTES_JAHR, zeitraumSchritt } from "../../lib/jahre.ts";
import { darf } from "../../lib/rollen.ts";
import { tabTitel } from "../../lib/tab-titel.ts";
import { useAction } from "../../lib/use-action.ts";
import { createBwaPlan, deleteBwaPlan, getBwaPlanSeite, updateBwaPlan } from "../../server/functions/bwa-plan.ts";
import type { Plan, PlanSeite, PlanVorschlag } from "../../server/modules/auswertungen/index.ts";
import styles from "../../styles/auswertungen.css?url";
import planStyles from "../../styles/plan.css?url";

/*
 * Planung (#1611): ein Plan je Wirtschaftsjahr. Ohne Plan zeigt die Seite den Vorschlag und legt ihn an, wie er dasteht. Jahr,
 * Vorgaben und geöffnete Zeile stehen in der Adresse.
 */

const search = z.object({
  jahr: z.optional(z.int().check(z.minimum(ERSTES_JAHR), z.maximum(LETZTES_JAHR))),
  /** Veränderung in Basispunkten, nur für den Vorschlag */
  regler: z.optional(z.int().check(z.minimum(-10_000), z.maximum(100_000))),
  verteilung: z.optional(z.enum(["saisonal", "gleichmaessig"])),
  zeile: z.optional(z.enum([...new Set([...FORM43_ZEILEN, ...FORM01_ZEILEN])] as [string, ...string[]])),
});

export const Route = createFileRoute("/_app/auswertungen_/planung")({
  validateSearch: search,
  loaderDeps: ({ search: { zeile: _, ...deps } }) => deps,
  loader: ({ deps: { jahr, regler = 0, verteilung = "saisonal" } }) =>
    getBwaPlanSeite({ data: { jahr, vorgaben: { regler, verteilung, reglerJeKostenart: {} } } }),
  head: () => ({ meta: [{ title: tabTitel("Planung") }], links: [styles, planStyles].map((href) => ({ rel: "stylesheet", href })) }),
  component: PlanungPage,
});

function PlanungPage() {
  const seite = Route.useLoaderData();
  const { user, wirtschaftsjahr: wj } = Route.useRouteContext();
  const navigate = useNavigate({ from: Route.fullPath });
  const { jahr, jahre, plan, vorschlag } = seite;
  const schreiben = darf(user.role, "inhaber");
  const ziel = (schritt: 1 | -1) => {
    const s = zeitraumSchritt({ jahr, code: KALENDERJAHR }, schritt, wj);
    return s && jahre.includes(s.ziel.jahr) ? { label: s.label, link: { to: "/auswertungen/planung" as const, search: { jahr: s.ziel.jahr } } } : null;
  };
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">
            <Link to="/auswertungen">Auswertungen</Link> › Planung
          </div>
          <h1>Planung {jahrText(jahr, wj)}</h1>
        </div>
        <div className="actions">
          <Link className="btn btn-ghost" to="/auswertungen/bwa" search={{ jahr }}>
            BWA
          </Link>
          <Zeitraumwahl label="Jahr wählen" zurueck={ziel(-1)} vor={ziel(1)}>
            <JahrAuswahl
              jahr={jahr}
              jahre={[...new Set([...jahre, jahr])].sort((a, b) => b - a)}
              wj={wj}
              onWahl={(j) => void navigate({ search: { jahr: j } })}
            />
          </Zeitraumwahl>
        </div>
      </div>
      {plan && <GespeicherterPlan key={plan.id} seite={seite} plan={plan} schreiben={schreiben} />}
      {vorschlag && <NeuerPlan key={jahr} seite={seite} vorschlag={vorschlag} schreiben={schreiben} />}
      {!plan && !vorschlag && (
        <section className="card">
          <p className="muted">Für {jahrText(jahr, wj)} gibt es keinen Plan. Anlegen lässt er sich für das letzte, das laufende und das nächste Jahr.</p>
        </section>
      )}
    </>
  );
}

function NeuerPlan({ seite: { jahr, form }, vorschlag, schreiben }: { seite: PlanSeite; vorschlag: PlanVorschlag; schreiben: boolean }) {
  const { wirtschaftsjahr: wj } = Route.useRouteContext();
  const { regler = 0, verteilung = "saisonal", zeile } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const router = useRouter();
  const anlegen = useServerFn(createBwaPlan);
  const { busy, notice, run } = useAction();
  // Übernommenes bleibt beim Ändern der Vorgaben: Der Schlüssel hängt nicht am Betrag
  const [uebernommen, setUebernommen] = useState<ReadonlySet<string>>(new Set());
  const { basis } = vorschlag;
  if (!schreiben || !basis) {
    return (
      <section className="card">
        <p className="muted">
          {basis
            ? "Für dieses Jahr gibt es noch keinen Plan."
            : "Ein Vorschlag braucht mindestens einen vollen gebuchten Monat. Buche zuerst Belege und Rechnungen."}
        </p>
      </section>
    );
  }
  const zeilen = vorschlag.zeilen.map((z) => (uebernommen.has(planZeileSchluessel(z)) ? { ...z, ausgenommen: null } : z));
  const monateDerBasis = planMonate(basis).length;
  const speichern = () =>
    run(async () => {
      await anlegen({ data: { jahr, plan: { basis: { von: basis.von, bis: basis.bis }, verteilung, regler, reglerJeKostenart: {}, zeilen } } });
      await router.invalidate({ sync: true });
    });
  return (
    <>
      <section className="card" aria-labelledby="plan-neu-titel">
        <h2 id="plan-neu-titel">Plan anlegen</h2>
        <p className="intro-absatz">
          Vorschlag aus deinen Buchungen vom {formatDate(basis.von)} bis {formatDate(basis.bis)}, dazu Dauerbelege, wiederkehrende Rechnungen, Abschreibungen
          und Darlehenszinsen. Der Plan bucht nichts.
        </p>
        {monateDerBasis < 12 && (
          <div className="banner banner-info" role="note">
            Gebucht {monateDerBasis === 1 ? "ist erst ein voller Monat" : `sind erst ${monateDerBasis} volle Monate`}. Fehlende Monate haben den Durchschnitt
            der vorhandenen.
          </div>
        )}
        {vorschlag.andereGewinnermittlung && (
          <div className="banner banner-info" role="note">
            Im Zeitraum der Buchungen galt eine andere Gewinnermittlung. Beträge können in einem anderen Monat stehen.
          </div>
        )}
        <PlanVorgaben regler={regler} verteilung={verteilung} onChange={(wahl) => void navigate({ search: (s) => ({ ...s, ...wahl }), resetScroll: false })} />
        <div className="actions">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void speichern()}>
            Plan anlegen
          </button>
        </div>
        <NoticeBanner notice={notice} />
      </section>
      <PlanAusgenommen form={form} zeilen={zeilen} busy={busy} onUebernehmen={(z) => setUebernommen((s) => new Set([...s, planZeileSchluessel(z)]))} />
      <PlanTabelle
        form={form}
        zeilen={zeilen}
        monate={planMonate(wirtschaftsjahr(jahr, wj)!)}
        jahr={jahrText(jahr, wj)}
        offen={zeile}
        busy={busy}
        onAusnehmen={(z) => setUebernommen((s) => new Set([...s].filter((k) => k !== planZeileSchluessel(z))))}
      />
    </>
  );
}

function GespeicherterPlan({ seite: { jahr, form }, plan, schreiben }: { seite: PlanSeite; plan: Plan; schreiben: boolean }) {
  const { wirtschaftsjahr: wj } = Route.useRouteContext();
  const { zeile } = Route.useSearch();
  const router = useRouter();
  const [aendern, loeschen] = [useServerFn(updateBwaPlan), useServerFn(deleteBwaPlan)];
  const { busy, notice, run } = useAction();
  const [fragt, setFragt] = useState(false);
  const { id, version, basis, verteilung, regler, reglerJeKostenart } = plan;
  const setzen = (z: PlanZeile, ausgenommen: string | null) =>
    run(
      async () => {
        const zeilen = plan.zeilen.map((p) => (planZeileSchluessel(p) === planZeileSchluessel(z) ? { ...p, ausgenommen } : p));
        await aendern({ data: { id, version, plan: { basis, verteilung, regler, reglerJeKostenart, zeilen } } });
        await router.invalidate({ sync: true });
      },
      `${z.bezeichnung || "Der Posten"} zählt im Plan ${ausgenommen === null ? "jetzt mit" : "nicht mehr"}.`,
    );
  return (
    <>
      {plan.zeitraumGeaendert && (
        <div className="banner banner-warn" role="note">
          Dein Wirtschaftsjahr hat sich seit dem Anlegen geändert, die Monate passen nicht mehr.{schreiben && " Lösche den Plan und leg ihn neu an."}
        </div>
      )}
      <NoticeBanner notice={notice} />
      <PlanTabelle
        form={form}
        zeilen={plan.zeilen}
        monate={plan.monate}
        jahr={jahrText(jahr, wj)}
        offen={zeile}
        busy={busy}
        onAusnehmen={schreiben ? (z) => void setzen(z, VON_HAND_AUSGENOMMEN) : undefined}
      />
      <PlanAusgenommen form={form} zeilen={plan.zeilen} busy={busy} onUebernehmen={schreiben ? (z) => void setzen(z, null) : undefined} />
      {schreiben && (
        <div className="actions">
          <button type="button" className="btn btn-danger" disabled={busy} onClick={() => setFragt(true)}>
            Plan löschen
          </button>
        </div>
      )}
      <ConfirmDialog
        open={fragt}
        title={`Plan ${jahrText(jahr, wj)} löschen?`}
        confirmLabel="Plan löschen"
        danger
        onClose={() => setFragt(false)}
        onConfirm={() =>
          void run(async () => {
            await loeschen({ data: { id, version } });
            await router.invalidate({ sync: true });
          })
        }
      >
        Buchungen sind nicht betroffen. Danach zeigt die Seite wieder den Vorschlag.
      </ConfirmDialog>
    </>
  );
}
