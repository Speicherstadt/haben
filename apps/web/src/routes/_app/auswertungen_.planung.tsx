import {
  formatTaxRate,
  planKostenartText,
  planMitUebernommenen,
  planMonate,
  planZeileSchluessel,
  VON_HAND_AUSGENOMMEN,
  wirtschaftsjahr,
  type BasisPoints,
  type Cents,
  type PlanKostenart,
  type PlanZeile,
  type TaxRate,
} from "@haben/core";
import { Link, createFileRoute, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type ReactNode } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { NoticeBanner } from "../../components/NoticeBanner.tsx";
import { PlanAusgenommen } from "../../components/PlanAusgenommen.tsx";
import { PlanNeuVorbelegen } from "../../components/PlanNeuVorbelegen.tsx";
import { PlanTabelle } from "../../components/PlanTabelle.tsx";
import { PlanVorgaben, prozentText, useReglerEingabe } from "../../components/PlanVorgaben.tsx";
import { JahrAuswahl, Zeitraumwahl } from "../../components/Zeitraumwahl.tsx";
import { formatDate } from "../../lib/format.ts";
import { jahrText, KALENDERJAHR, zeitraumSchritt } from "../../lib/jahre.ts";
import { MAX_UEBERNOMMEN, planExportAdresse, planSuche, type PlanSuche } from "../../lib/plan-auswahl.ts";
import { postenName } from "../../lib/plan-posten.ts";
import { darf } from "../../lib/rollen.ts";
import { tabTitel } from "../../lib/tab-titel.ts";
import { useAction, type Notice } from "../../lib/use-action.ts";
import { useFokusInListe } from "../../lib/use-fokus-in-liste.ts";
import { useFokusNachSperre } from "../../lib/use-fokus-nach-sperre.ts";
import { createBwaPlan, deleteBwaPlan, getBwaPlanSeite, updateBwaPlan, updateBwaPlanMonat, updateBwaPlanRegler } from "../../server/functions/bwa-plan.ts";
import type { Plan, PlanSeite, PlanVorschlag } from "../../server/modules/auswertungen/index.ts";
import styles from "../../styles/auswertungen.css?url";
import planStyles from "../../styles/plan.css?url";

/*
 * Planung (#1611): ein Plan je Wirtschaftsjahr. Ohne Plan zeigt die Seite den Vorschlag und legt ihn an, wie er dasteht. Jahr,
 * Vorgaben, Übernommenes und geöffnete Zeile stehen in der Adresse (lib/plan-auswahl.ts, auch für den Export). Im Kopf lädt „CSV“
 * bzw. „PDF“ den gezeigten Stand herunter.
 */

export const Route = createFileRoute("/_app/auswertungen_/planung")({
  validateSearch: planSuche,
  loaderDeps: ({ search: { zeile: _, uebernommen: _u, ...deps } }) => deps,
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
          <Zeitraumwahl label="Jahr wählen" zurueck={ziel(-1)} vor={ziel(1)}>
            <JahrAuswahl
              jahr={jahr}
              jahre={[...new Set([...jahre, jahr])].sort((a, b) => b - a)}
              wj={wj}
              onWahl={(j) => void navigate({ search: { jahr: j } })}
            />
          </Zeitraumwahl>
          {(plan || vorschlag?.basis) && <Export jahr={jahr} gespeichert={plan !== null} />}
          <Link className="btn" to="/auswertungen/bwa" search={{ jahr }}>
            BWA
          </Link>
        </div>
      </div>
      <PlanInhalt key={jahr} seite={seite} schreiben={schreiben} />
      {!plan && !vorschlag && (
        <section className="card">
          <p className="muted">
            Für {jahrText(jahr, wj)} gibt es keinen Plan.{schreiben && " Anlegen lässt er sich für das letzte, das laufende und das nächste Jahr."}
          </p>
        </section>
      )}
    </>
  );
}

/**
 * Export als CSV oder PDF (A4 quer), ohne Dialog; beide sind Links zum Download. Am Vorschlag zählt die Adresse, auch während der
 * neue noch lädt: Wer die Veränderung tippt und gleich klickt, bekommt die Datei mit ihr.
 */
function Export({ jahr, gespeichert }: { jahr: number; gespeichert: boolean }) {
  const gezeigt = Route.useSearch();
  const adresse = useRouterState({ select: ({ location: { pathname, search } }) => (pathname === Route.fullPath ? (search as PlanSuche) : gezeigt) });
  const suche = gespeichert ? {} : (adresse.jahr ?? jahr) === jahr ? adresse : gezeigt;
  return (
    <>
      <a className="btn" href={planExportAdresse("csv", jahr, suche)} download>
        CSV
      </a>
      <a className="btn" href={planExportAdresse("pdf", jahr, suche)} download>
        PDF
      </a>
    </>
  );
}

interface Aktion {
  busy: boolean;
  setNotice: (notice: Notice) => void;
  /**
   * Speichert, lädt neu und meldet den Erfolg, ohne `art` mit Fokus: Der Knopf dazu ist danach weg. `ruhig` bleibt die Seite an
   * ihrer Stelle
   */
  speichern: (arbeit: () => Promise<unknown>, erfolg: string, art?: { ruhig: true }) => Promise<boolean>;
  ausfuehren: (arbeit: () => Promise<unknown>) => Promise<boolean>;
}

/** Hält die Meldung über den Wechsel zwischen Vorschlag und gespeichertem Plan */
function PlanInhalt({ seite, schreiben }: { seite: PlanSeite; schreiben: boolean }) {
  const router = useRouter();
  const { busy, notice, setNotice, run } = useAction();
  const { plan, vorschlag } = seite;
  useFokusNachSperre(busy);
  const speichern: Aktion["speichern"] = async (arbeit, erfolg, art) => {
    const ok = await run(async () => {
      await arbeit();
      await router.invalidate({ sync: true });
    });
    if (ok) setNotice({ tone: "ok", text: erfolg, ...(art ?? { fokus: true }) });
    return ok;
  };
  const aktion = { busy, setNotice, speichern, ausfuehren: run };
  return (
    <>
      <NoticeBanner notice={notice} />
      {plan && <GespeicherterPlan key={plan.id} seite={seite} plan={plan} schreiben={schreiben} aktion={aktion} />}
      {vorschlag && <NeuerPlan seite={seite} vorschlag={vorschlag} aktion={aktion} />}
    </>
  );
}

const hinweis = (text: ReactNode) => (
  <div className="banner banner-info" role="note">
    {text}
  </div>
);

interface PlanProps {
  seite: PlanSeite;
  schreiben: boolean;
  aktion: Aktion;
}

/** Die Zeilen des Vorschlags mit dem, was laut Adresse übernommen ist */
function useUebernommen(vorschlag: readonly PlanZeile[], setNotice: Aktion["setNotice"]) {
  const { uebernommen = [] } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const merken = useFokusInListe(false);
  const zeilen = planMitUebernommenen(vorschlag, uebernommen);
  const planen = (zeile: PlanZeile, ja: boolean, knopf: HTMLElement) => {
    if (ja && uebernommen.length >= MAX_UEBERNOMMEN) {
      const text = `Mehr als ${MAX_UEBERNOMMEN} Posten nimmt der Vorschlag nicht auf. Leg den Plan an und übernimm die übrigen danach.`;
      return setNotice({ tone: "info", text });
    }
    const schluessel = planZeileSchluessel(zeile);
    const mit = (bisher: readonly string[] = []) => [...bisher.filter((k) => k !== schluessel), ...(ja ? [schluessel] : [])];
    merken(knopf);
    void navigate({
      search: ({ uebernommen: bisher, ...s }) => {
        const neu = mit(bisher);
        return neu.length > 0 ? { ...s, uebernommen: neu } : s;
      },
      resetScroll: false,
    });
    setNotice({ tone: "ok", text: planText(zeile, ja, "Vorschlag"), ruhig: true });
  };
  return { zeilen, planen };
}

function NeuerPlan({ seite: { jahr, form }, vorschlag, aktion: { busy, setNotice, speichern } }: Omit<PlanProps, "schreiben"> & { vorschlag: PlanVorschlag }) {
  const { wirtschaftsjahr: wj } = Route.useRouteContext();
  const { regler = 0, verteilung = "saisonal", zeile } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const router = useRouter();
  const adresse = useRouterState({
    select: ({ location: { pathname, search } }) => (pathname === Route.fullPath ? ((search as { regler?: number }).regler ?? 0) : regler),
  });
  const anlegen = useServerFn(createBwaPlan);
  const waehlen = (wahl: { regler?: number; verteilung?: typeof verteilung }) => void navigate({ search: (s) => ({ ...s, ...wahl }), resetScroll: false });
  // Eine alte Meldung geht beim Tippen, nicht beim Verlassen des Felds: Das löst schon das Drücken auf einen Knopf aus, er rückte
  // vor dem Loslassen weg und bekäme keinen Klick
  const eingabe = useReglerEingabe(
    { regler, adresse },
    (neu) => waehlen({ regler: neu }),
    () => setNotice(null),
  );
  const verteilen = (neu: typeof verteilung) => {
    setNotice(null);
    waehlen({ verteilung: neu });
  };
  const { zeilen, planen } = useUebernommen(vorschlag.zeilen, setNotice);
  const { basis } = vorschlag;
  if (!basis) {
    return (
      <section className="card">
        <p className="muted">
          Ein Vorschlag braucht mindestens einen vollen gebuchten Monat. Buche zuerst <Link to="/belege">Belege</Link> und{" "}
          <Link to="/rechnungen">Rechnungen</Link>.
        </p>
      </section>
    );
  }
  const monateDerBasis = planMonate(basis).length;
  const planAnlegen = () => {
    setNotice(null);
    if (!eingabe.pruefen()) return;
    // Gespeichert wird nur, was die Tabelle zeigt: Eine Eingabe direkt vor dem Klick muss erst gerechnet sein
    if (!eingabe.gilt || router.state.isLoading) {
      eingabe.uebernehmen();
      return setNotice({ tone: "info", text: "Noch nicht angelegt: Die Vorgaben haben sich gerade geändert. Prüf den Vorschlag und leg ihn dann an." });
    }
    const plan = { basis: { von: basis.von, bis: basis.bis }, verteilung, regler, reglerJeKostenart: {}, zeilen };
    void speichern(() => anlegen({ data: { jahr, plan } }), `Plan ${jahrText(jahr, wj)} angelegt.`);
  };
  return (
    <>
      <section className="card" aria-labelledby="plan-neu-titel">
        <h2 id="plan-neu-titel">Plan anlegen</h2>
        <p className="intro-absatz">
          Vorschlag aus deinen Buchungen vom {formatDate(basis.von)} bis {formatDate(basis.bis)}, dazu Dauerbelege, wiederkehrende Rechnungen, Abschreibungen
          und Darlehenszinsen. Der Plan bucht nichts.
        </p>
        {monateDerBasis < 12 &&
          hinweis(
            `Gebucht ${monateDerBasis === 1 ? "ist erst ein voller Monat" : `sind erst ${monateDerBasis} volle Monate`}. Geschätztes hat in den fehlenden Monaten den Durchschnitt der vorhandenen.`,
          )}
        {vorschlag.andereGewinnermittlung &&
          hinweis("Im Zeitraum der Buchungen galt eine andere Gewinnermittlung. Beträge können in einem anderen Monat stehen.")}
        <PlanVorgaben eingabe={eingabe} verteilung={verteilung} onVerteilung={verteilen} />
        {regler !== 0 &&
          !zeilen.some((z) => z.basis !== null && z.ausgenommen === null) &&
          hinweis("Nichts in diesem Vorschlag ist geschätzt, die Veränderung wirkt hier nicht.")}
        <div className="actions">
          {/* Drücken verlässt das Feld nicht: Sonst könnte der neue Vorschlag schon vor dem Loslassen da sein, und der Klick speicherte ihn
              ungesehen. Was im Feld steht, übernimmt planAnlegen */}
          <button type="button" className="btn btn-primary" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={planAnlegen}>
            Plan anlegen
          </button>
        </div>
      </section>
      <PlanAusgenommen form={form} zeilen={zeilen} busy={busy} onUebernehmen={(z, knopf) => planen(z, true, knopf)} />
      <PlanTabelle
        form={form}
        zeilen={zeilen}
        monate={planMonate(wirtschaftsjahr(jahr, wj)!)}
        titel={`Vorschlag ${jahrText(jahr, wj)}`}
        jahr={jahrText(jahr, wj)}
        offen={zeile}
        busy={busy}
        onAusnehmen={(z, knopf) => planen(z, false, knopf)}
      />
    </>
  );
}

const planText = (z: PlanZeile, ja: boolean, wo: "Plan" | "Vorschlag") => `${postenName(z)} zählt im ${wo} ${ja ? "jetzt mit" : "nicht mehr"}.`;

function GespeicherterPlan({ seite: { jahr, form, planbar, steuerregeln, quellenGeaendert }, plan, schreiben, aktion }: PlanProps & { plan: Plan }) {
  const { busy, speichern } = aktion;
  const { wirtschaftsjahr: wj } = Route.useRouteContext();
  const { zeile } = Route.useSearch();
  const [aendern, loeschen, monatAendern, reglerAendern] = [
    useServerFn(updateBwaPlan),
    useServerFn(deleteBwaPlan),
    useServerFn(updateBwaPlanMonat),
    useServerFn(updateBwaPlanRegler),
  ];
  const [fragt, setFragt] = useState(false);
  const { id, version, basis, verteilung, regler, reglerJeKostenart } = plan;
  const merken = useFokusInListe(busy);
  const setzen = (z: PlanZeile, neu: Partial<PlanZeile>, erfolg: string) =>
    speichern(
      () => {
        const zeilen = plan.zeilen.map((p) => (planZeileSchluessel(p) === planZeileSchluessel(z) ? { ...p, ...neu } : p));
        return aendern({ data: { id, version, plan: { basis, verteilung, regler, reglerJeKostenart, zeilen } } });
      },
      erfolg,
      { ruhig: true },
    );
  const planen = (z: PlanZeile, ausgenommen: string | null, knopf: HTMLElement) => {
    merken(knopf);
    void setzen(z, { ausgenommen }, planText(z, ausgenommen === null, "Plan"));
  };
  const satzWaehlen = (z: PlanZeile, steuersatz: TaxRate) => {
    if (!busy) void setzen(z, { steuersatz }, `${postenName(z)}: Steuersatz ${formatTaxRate(steuersatz)} gespeichert.`);
  };
  const monatSpeichern = (kostenart: PlanKostenart, monat: string, betrag: Cents | null) => {
    if (busy) return;
    const name = planKostenartText(kostenart);
    void speichern(
      () => monatAendern({ data: { id, jahr, version, kostenart, monat, betrag } }),
      betrag === null ? `${name}: Monat zurück zur Vorbelegung.` : `${name}: Monatswert von Hand gespeichert.`,
      { ruhig: true },
    );
  };
  const reglerSpeichern = (kostenart: PlanKostenart, neu: BasisPoints) => {
    if (busy) return;
    void speichern(
      () => reglerAendern({ data: { id, jahr, version, kostenart, regler: neu } }),
      `${planKostenartText(kostenart)}: Veränderung ${prozentText(neu)} % gespeichert.`,
      { ruhig: true },
    );
  };
  return (
    <>
      {schreiben && <PlanNeuVorbelegen plan={plan} planbar={planbar} quellenGeaendert={quellenGeaendert} jahrName={jahrText(jahr, wj)} aktion={aktion} />}
      {plan.zeitraumGeaendert && (
        <div className="banner banner-warn" role="note">
          Dein Wirtschaftsjahr hat sich seit dem Anlegen geändert, die Monate passen nicht mehr.
          {schreiben && (planbar ? " Lösche den Plan und leg ihn neu an." : " Neu anlegen lässt er sich für dieses Jahr nicht mehr.")}
        </div>
      )}
      <PlanTabelle
        form={form}
        zeilen={plan.zeilen}
        monate={plan.monate}
        titel={`Plan ${jahrText(jahr, wj)}`}
        herkunft={`Angelegt aus Buchungen vom ${formatDate(basis.von)} bis ${formatDate(basis.bis)}${regler === 0 ? "" : `, Veränderung ${prozentText(regler)} %`}, ${verteilung === "saisonal" ? "verteilt wie bisher gebucht" : "gleichmäßig verteilt"}.`}
        jahr={jahrText(jahr, wj)}
        offen={zeile}
        busy={busy}
        bearbeiten={
          schreiben && !plan.zeitraumGeaendert ? { version, regler, reglerJeKostenart, onMonat: monatSpeichern, onRegler: reglerSpeichern } : undefined
        }
        steuer={plan.zeitraumGeaendert ? undefined : { regeln: steuerregeln, ab: plan.monate[0]!, onWahl: schreiben ? satzWaehlen : undefined }}
        onAusnehmen={schreiben ? (z, knopf) => planen(z, VON_HAND_AUSGENOMMEN, knopf) : undefined}
      />
      <PlanAusgenommen form={form} zeilen={plan.zeilen} busy={busy} onUebernehmen={schreiben ? (z, knopf) => planen(z, null, knopf) : undefined} />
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
        onConfirm={() => void speichern(() => loeschen({ data: { id, version } }), `Plan ${jahrText(jahr, wj)} gelöscht.`)}
      >
        {planbar
          ? "Buchungen sind nicht betroffen. Danach zeigt die Seite wieder den Vorschlag."
          : `Der Plan ist danach endgültig weg: Für ${jahrText(jahr, wj)} lässt sich keiner mehr anlegen, und einen neuen Vorschlag gibt es nicht. Buchungen sind nicht betroffen.`}
      </ConfirmDialog>
    </>
  );
}
