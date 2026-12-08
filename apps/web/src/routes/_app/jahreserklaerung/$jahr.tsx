import { isEinzelunternehmen } from "@haben/core";
import { RECHTSFORMEN, formatEuro, isKapitalgesellschaft } from "@haben/core";
import { Link, createFileRoute, notFound, useNavigate, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnlageNFields, toArbeitnehmerDraft } from "../../../components/AnlageN.tsx";
import { GewstSection, KapgAngaben, KapgGemeinsameHinweise, KstSection } from "../../../components/KapgErklaerungen.tsx";
import { EricHinweis } from "../../../components/EricHinweis.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { VastBelege } from "../../../components/VastBelege.tsx";
import { KIRCHENSTEUER_HINWEIS } from "../../../lib/kirchensteuer.ts";
import { useAction } from "../../../lib/use-action.ts";
import { useSubmitCheck } from "../../../lib/use-submit-check.ts";
import { getAnnualReturns, saveIncomeTaxInputs } from "../../../server/functions/annual.ts";
import styles from "../../../styles/auswertungen.css?url";
import { ScrollTable } from "../../../components/ScrollTable.tsx";
import { Block } from "../../../components/jahreserklaerung/Block.tsx";
import { ErklaerteZeilen } from "../../../components/jahreserklaerung/ErklaerteZeilen.tsx";
import { Amount, ErsatzBlock, EstFehler, KinderBlock, VorsorgeBlock, centsText, sumOf, sumText } from "../../../components/jahreserklaerung/EstAngaben.tsx";
import { estAngabenLesen, type Formularwerte, type KindDraft } from "../../../components/jahreserklaerung/est-pruefung.ts";
import { Reihenfolge, SentPill } from "../../../components/jahreserklaerung/Reihenfolge.tsx";
import { Row } from "../../../components/jahreserklaerung/Row.tsx";
import type { Data } from "../../../components/jahreserklaerung/typen.ts";
import { SubmitPanel } from "./-jahr-senden.tsx";
import { GbrSection } from "./-gbr.tsx";
import { GbrKapitalSection } from "./-gbr-kapital.tsx";
import { GbrZuordnungSection } from "./-gbr-zuordnung.tsx";
import { EuerSection, History, Issues, sperrgrund, UstSection } from "./-jahr-teile.tsx";
import { JahrAuswahl, Zeitraumwahl } from "../../../components/Zeitraumwahl.tsx";
import { jahrSchritt } from "../../../lib/jahre.ts";

export const Route = createFileRoute("/_app/jahreserklaerung/$jahr")({
  loader: ({ params }) => {
    const year = Number(params.jahr);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) throw notFound();
    return getAnnualReturns({ data: year });
  },
  head: ({ loaderData }) => ({ meta: [{ title: `Jahreserklärung ${loaderData?.year ?? ""} · Haben` }], links: [{ rel: "stylesheet", href: styles }] }),
  component: AnnualPage,
});

function AnnualPage() {
  const data = Route.useLoaderData();
  const navigate = useNavigate();
  const zurueck = jahrSchritt(data.year, -1);
  const vor = jahrSchritt(data.year, 1);
  // GmbH und UG: Körperschaftsteuer statt Einkommensteuer, Bilanz statt EÜR; hier bleibt die Umsatzsteuer
  const gesellschaft = isKapitalgesellschaft(data.rechtsform);
  const persoenlich = isEinzelunternehmen(data.rechtsform) && data.est;

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Jahreserklärung</div>
          <h1>Steuerjahr {data.year}</h1>
        </div>
        <div className="actions">
          <Zeitraumwahl
            label="Jahr wählen"
            fokus="jahreserklaerung-jahr"
            zurueck={zurueck ? { label: zurueck.label, link: { to: "/jahreserklaerung/$jahr", params: { jahr: String(zurueck.jahr) } } } : null}
            vor={vor ? { label: vor.label, link: { to: "/jahreserklaerung/$jahr", params: { jahr: String(vor.jahr) } } } : null}
          >
            <JahrAuswahl
              jahr={data.year}
              jahre={data.years.includes(data.year) ? data.years : [data.year, ...data.years]}
              onWahl={(jahr) => void navigate({ to: "/jahreserklaerung/$jahr", params: { jahr: String(jahr) } })}
            />
          </Zeitraumwahl>
        </div>
      </div>

      {data.mode === "simuliert" && <EricHinweis />}

      {gesellschaft && (
        <p className="muted small" style={{ margin: 0, maxWidth: 760 }}>
          Umsatzsteuer-, Körperschaftsteuer- und Gewerbesteuererklärung rechnet Haben aus den Buchungen und dem <Link to="/abschluss">Jahresabschluss</Link>.
          Anlage EÜR und Einkommensteuer gibt es für {RECHTSFORMEN[data.rechtsform]} nicht.
        </p>
      )}

      <div className="stack" style={{ gap: 24 }}>
        <Reihenfolge data={data} />
        {data.gbr && <GbrSection key={data.year} report={data.gbr} vermerkt={data.euer.submitted !== null} />}
        {data.gbrKapital && <GbrKapitalSection key={data.year} kapital={data.gbrKapital} />}
        {data.gbr && data.gbrZuordnung && (
          <GbrZuordnungSection
            key={data.year}
            year={data.year}
            buchungen={data.gbrZuordnung}
            partners={data.gbr.rows}
            vermerkt={data.euer.submitted !== null}
          />
        )}
        <UstSection data={data} />
        {!gesellschaft && <EuerSection data={data} />}
        {persoenlich && <EstSection data={{ ...data, est: persoenlich }} />}
        {data.kapg && <KapgGemeinsameHinweise data={data} />}
        {data.kapg && <KstSection data={data} />}
        {data.kapg && <GewstSection data={data} />}
        {data.kapg && <KapgAngaben data={data} />}
        {/* Die vorausgefüllte Steuererklärung gibt es nur für die Einkommensteuer einer Person */}
        {persoenlich && (
          <div id="vast" className="jump-target">
            <VastBelege data={data} />
          </div>
        )}
        <History data={data} />
      </div>
    </>
  );
}

/** Bis das Formular nach dem ersten Rendern gelesen ist; die Felder tragen dann gespeicherte, also gültige Werte */
const UNBERUEHRT: Formularwerte = { get: () => null };

/**
 * Klappt jeden Block um ein Feld mit Fehler auf, auch verschachtelte, und setzt den Fokus aufs erste (#1277). Im
 * zugeklappten Block findet der Fokus von useSubmitCheck das Feld nicht, und das Speichern bliebe ohne Rückmeldung.
 */
function fehlerAufklappen(bereich: HTMLElement | null) {
  const felder = bereich?.querySelectorAll<HTMLElement>('[aria-invalid="true"]') ?? [];
  for (const feld of felder) for (let block = feld.closest("details"); block; block = block.parentElement?.closest("details") ?? null) block.open = true;
  felder[0]?.focus();
}

/**
 * Zustand und Speichern der Angaben zur Einkommensteuer: Kinder und Anlage N im Zustand, Beträge in Feldern mit `name`.
 * Für die Fehler bei jedem Rendern (useSubmitCheck) liest `formularGeaendert` das Formular nach jeder Eingabe neu (#1277).
 */
type PersoenlicheErklaerung = Data & { est: NonNullable<Data["est"]> };

function useEstFormular(data: PersoenlicheErklaerung) {
  const { est } = data;
  const a = est.angaben;
  const router = useRouter();
  const save = useServerFn(saveIncomeTaxInputs);
  const [kinder, setKinder] = useState<KindDraft[]>(() => a.kinder.map((k, key) => ({ ...k, key, kinderbetreuung: centsText(k.kinderbetreuung) })));
  // Nach dem Vermerk ist die Erklärung von außen abgegeben; die Maske wird gelesen, bis jemand sie ausdrücklich öffnet (#1083)
  const [bearbeiten, setBearbeiten] = useState(false);
  const gesperrt = est.submitted !== null && !bearbeiten;
  const [anA, setAnA] = useState(() => toArbeitnehmerDraft(a.arbeitnehmer?.a));
  const [anB, setAnB] = useState(() => toArbeitnehmerDraft(a.arbeitnehmer?.b));
  const action = useAction();
  const [eingaben, setEingaben] = useState(UNBERUEHRT);
  const pruefung = useSubmitCheck(estAngabenLesen(eingaben, est.zusammen, { kinder, anA, anB }).fehler);
  const felder = useRef<HTMLFieldSetElement | null>(null);
  // Werte, die der Browser beim Neuladen wiederherstellt, lösen kein onChange aus
  useEffect(() => {
    const form = felder.current?.form;
    if (form) setEingaben(new FormData(form));
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Gesperrt speichert nichts: landet ein Fehlklick beim Umschalten der Fußzeile auf dem Absende-Knopf, darf er die
    // nur zum Lesen geöffnete Maske nicht überschreiben (#1141)
    if (gesperrt) return;
    // Mit einem Fehler wird nichts gespeichert; die Meldung steht am Feld
    if (!pruefung.check()) {
      fehlerAufklappen(felder.current);
      return;
    }
    const frisch = new FormData(event.currentTarget);
    const { angaben, fehler } = estAngabenLesen(frisch, est.zusammen, { kinder, anA, anB });
    // Wich der gelesene Stand doch ab (ein Wert ohne Eingabe), nichts still weglassen: neu lesen, der nächste Druck zeigt den Fehler
    if (Object.values(fehler).some((meldung) => meldung !== null)) {
      setEingaben(frisch);
      return;
    }
    // Nach dem Speichern wieder sperren: die Maske ist ohne „Angaben bearbeiten" nur zum Lesen da, und ein
    // zweiter Klick auf „Angaben speichern" darf die Eingabe nicht offen lassen (#1098)
    const gespeichert = await action.run(async () => {
      await save({ data: { year: data.year, angaben } });
      await router.invalidate();
    }, "Angaben gespeichert.");
    if (gespeichert) setBearbeiten(false);
  }

  return {
    ...action,
    kinder,
    setKinder,
    anA,
    setAnA,
    anB,
    setAnB,
    gesperrt,
    setBearbeiten,
    pruefung,
    onSubmit,
    formularGeaendert: (event: FormEvent<HTMLFormElement>) => setEingaben(new FormData(event.currentTarget)),
    // Nur die Felder im fieldset: die Zeilenwerte darüber prüfen ihre Eingaben selbst
    felderRef: (element: HTMLFieldSetElement | null) => {
      pruefung.form(element);
      felder.current = element;
    },
  };
}

function EstSection({ data }: { data: PersoenlicheErklaerung }) {
  const { est } = data;
  const a = est.angaben;
  const { kinder, setKinder, anA, setAnA, anB, setAnB, gesperrt, setBearbeiten, pruefung, onSubmit, formularGeaendert, felderRef, busy, notice, setNotice } =
    useEstFormular(data);
  const nameA = est.person.a?.split(" ")[0] ?? "Person A";
  const nameB = est.person.b?.split(" ")[0] ?? "Ehegatte";

  return (
    <section className="grid-main jump-target" id="est" aria-labelledby="est-heading">
      <form className="card" noValidate onSubmit={onSubmit} onChange={formularGeaendert} aria-label="Angaben zur Einkommensteuer">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
          <h2 id="est-heading">Einkommensteuererklärung {data.year}</h2>
          <SentPill teil={est} />
        </div>
        <Issues issues={est.issues} />
        <ScrollTable className="report-table">
          <tbody>
            <Row label="Steuerpflichtige Person" value={est.person.a ?? "–"} text />
            <Row label="Veranlagung" value={est.zusammen ? `Zusammen mit ${est.person.b ?? "–"}` : "Einzeln"} text />
            {/* Ohne Buchungen im Jahr steht hier 0,00 — das ist keine Aussage über den Gewinn,
                  sondern über Habens Datenlage (#869) */}
            {est.gewinn !== 0 && <Row label="Gewinn laut EÜR" value={formatEuro(est.gewinn)} />}
            <Row label="Anlagen" value={est.anlagen.join(", ")} text />
          </tbody>
        </ScrollTable>
        <ScrollTable className="report-table">
          <tbody>
            {est.prognose.einkuenfteArbeit !== 0 && <Row label="Einkünfte aus Arbeitslohn (geschätzt)" value={formatEuro(est.prognose.einkuenfteArbeit)} />}
            <Row label="Zu versteuerndes Einkommen (geschätzt)" value={formatEuro(est.prognose.zvE)} />
            <Row
              label="Voraussichtliche Steuer"
              value={formatEuro(est.prognose.gesamt)}
              teile={[
                `ESt ${formatEuro(est.prognose.einkommensteuer)}`,
                est.prognose.soli ? `Soli ${formatEuro(est.prognose.soli)}` : "",
                est.prognose.kirchensteuer ? `KiSt ${formatEuro(est.prognose.kirchensteuer)}` : "",
              ].filter(Boolean)}
            />
            {est.prognose.steuerabzug > 0 && (
              <>
                <Row label="Bereits einbehalten (Lohnsteuer, Soli, KiSt)" value={formatEuro(est.prognose.steuerabzug)} />
                <Row
                  label={est.prognose.verbleibend >= 0 ? "Voraussichtlich nachzuzahlen" : "Voraussichtliche Erstattung"}
                  value={formatEuro(Math.abs(est.prognose.verbleibend))}
                  total
                />
              </>
            )}
          </tbody>
        </ScrollTable>

        {/* Ohne Vermerk hängt keine Zeile, dann zeigt der Baustein nichts. Mit Vermerk muss die Eingabe auch ohne
            gespeicherte Zeile erreichbar sein, sonst ließen sich die Anlagen nie erfassen (#1149) */}
        <ErklaerteZeilen form="est" year={data.year} zeilen={est.erklaert} vermerkt={est.submitted !== null} />

        <fieldset disabled={gesperrt} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }} ref={felderRef}>
          <EstFehler.Provider value={pruefung.error}>
            <AnlageNFields p="a" wer={nameA} draft={anA} onChange={setAnA} />
            {est.zusammen && <AnlageNFields p="b" wer={nameB} draft={anB} onChange={setAnB} />}

            <VorsorgeBlock est={est} />

            <Block
              title="Sonderausgaben und Belastungen"
              summary={sumText(sumOf(a.sonderausgaben.kirchensteuerGezahlt, a.sonderausgaben.spenden, a.krankheitskosten))}
              open={false}
            >
              <div className="form-grid">
                <Amount name="kistGezahlt" label="Gezahlte Kirchensteuer" value={a.sonderausgaben.kirchensteuerGezahlt} hint={KIRCHENSTEUER_HINWEIS} />
                <Amount name="kistErstattet" label="Erstattete Kirchensteuer" value={a.sonderausgaben.kirchensteuerErstattet} />
                <Amount name="spenden" label="Spenden und Mitgliedsbeiträge" value={a.sonderausgaben.spenden} hint="an steuerbegünstigte Empfänger im Inland" />
                <Amount name="krankheitskosten" label="Krankheitskosten" value={a.krankheitskosten} hint="selbst getragen, nach Erstattungen" />
              </div>
            </Block>

            <Block
              title="Haushaltsnahe Aufwendungen (§ 35a EStG)"
              summary={sumText(sumOf(a.haushaltsnah.minijobs, a.haushaltsnah.dienstleistungen, a.haushaltsnah.handwerker))}
              open={false}
            >
              <div className="form-grid">
                <Amount name="minijobs" label="Minijobs im Haushalt" value={a.haushaltsnah.minijobs} />
                <Amount
                  name="dienstleistungen"
                  label="Haushaltsnahe Dienstleistungen"
                  value={a.haushaltsnah.dienstleistungen}
                  hint="z. B. Reinigung, Gartenpflege"
                />
                <Amount name="handwerker" label="Handwerkerleistungen" value={a.haushaltsnah.handwerker} hint="nur Arbeits-, Maschinen- und Fahrtkosten" />
              </div>
            </Block>

            <KinderBlock kinder={kinder} setKinder={setKinder} />

            <Block
              title="Kapitalerträge (Anlage KAP)"
              summary={sumText(sumOf(a.kap?.ertraegeMitSteuerabzug, a.kap?.ertraegeOhneSteuerabzugInland, a.kap?.ertraegeAusland))}
              open={false}
            >
              <div className="form-grid">
                <Amount name="kapMit" label="Erträge mit Steuerabzug" value={a.kap?.ertraegeMitSteuerabzug} hint="laut Steuerbescheinigung der Bank" />
                <Amount name="kapSpb" label="Davon genutzter Sparer-Pauschbetrag" value={a.kap?.sparerPauschbetrag} />
                <Amount name="kapOhneInl" label="Inländische Erträge ohne Steuerabzug" value={a.kap?.ertraegeOhneSteuerabzugInland} />
                <Amount name="kapAusl" label="Ausländische Erträge" value={a.kap?.ertraegeAusland} />
                <Amount name="kapESt" label="Einbehaltene Kapitalertragsteuer" value={a.kap?.kapitalertragsteuer} />
                <Amount name="kapSoli" label="Solidaritätszuschlag" value={a.kap?.soli} />
                <Amount name="kapKiSt" label="Kirchensteuer zur Kapitalertragsteuer" value={a.kap?.kirchensteuer} />
                <label className="checkbox" style={{ alignSelf: "end" }}>
                  <input type="checkbox" name="guenstigerpruefung" defaultChecked={a.kap?.guenstigerpruefung ?? false} />
                  Günstigerprüfung beantragen
                </label>
              </div>
            </Block>

            <ErsatzBlock est={est} />
          </EstFehler.Provider>
        </fieldset>
        <p className="small muted" style={{ margin: 0 }}>
          Beträge in Euro; ELSTER bekommt volle Euro, mit Cent nur die Steuern auf Kapitalerträge und Nr. 3 bis 7 der Lohnsteuerbescheinigungen, die Summe des
          Bruttoarbeitslohns ohne Cent. Übermittelt werden die gespeicherten Angaben.
        </p>
        {/* Speichern bleibt unten sichtbar; der Hinweis steht davor, weil der Footer mit negativem Rand darüber liegt.
            Beide Knöpfe stehen an verschiedener Stelle: „Angaben speichern“ links, „Angaben bearbeiten“ rechts. Teilen
            sie sich denselben Platz, tauscht der Klick den Knopf unter dem aufgelegten Zeiger aus, und das Loslassen
            speichert die gerade erst geöffnete, leere Maske (#1141). */}
        <div className="form-sticky-footer">
          <NoticeBanner notice={notice} />
          <div className="actions" style={{ alignItems: "center" }}>
            {!gesperrt && (
              <button type="submit" className="btn btn-primary" disabled={busy}>
                Angaben speichern
              </button>
            )}
            <span className="small muted">
              {gesperrt
                ? `Außerhalb von Haben abgegeben; Haben rechnet ${formatEuro(est.prognose.gesamt)}.`
                : `Voraussichtliche Steuer ${formatEuro(est.prognose.gesamt)}`}
            </span>
            {gesperrt && (
              <button
                type="button"
                className="btn"
                style={{ marginLeft: "auto" }}
                onClick={() => {
                  setNotice(null);
                  setBearbeiten(true);
                }}
              >
                Angaben bearbeiten
              </button>
            )}
          </div>
        </div>
      </form>
      <SubmitPanel form="est" data={data} sperrgrund={sperrgrund(est.issues)} sent={Boolean(est.sent)} submitted={est.submitted} />
    </section>
  );
}
