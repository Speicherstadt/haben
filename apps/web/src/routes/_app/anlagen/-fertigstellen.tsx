import {
  ASSET_KINDS,
  ASSET_METHODS,
  type AssetKind,
  type AssetMethod,
  assetAccount,
  formatEuro,
  constructionCost,
  germanDay,
  lastCostDate,
  usesUsefulLife,
} from "@haben/core";
import { useRouteContext, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useRef, useState } from "react";
import { kindPatch } from "../../../components/AssetForm.tsx";
import { methodChoices } from "../../../components/AssetFormAbschreibung.tsx";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { DatumFeld } from "../../../components/DatumFeld.tsx";
import { Field } from "../../../components/Field.tsx";
import { Nutzungsdauer } from "../../../components/Nutzungsdauer.tsx";
import { Select } from "../../../components/Select.tsx";
import { formatDate, parseUsefulLifeMonths } from "../../../lib/format.ts";
import { meldungMitFokus } from "../../../lib/fokus-woanders.ts";
import type { useAction } from "../../../lib/use-action.ts";
import { useFokusNachSperre } from "../../../lib/use-fokus-nach-sperre.ts";
import { useSubmitCheck } from "../../../lib/use-submit-check.ts";
import { completeAssetFn, type getAssetDetail } from "../../../server/functions/assets.ts";
import { KostenTabelle, type KostenZeile } from "./-kosten-tabelle.tsx";

/*
 * Anlage im Bau (#3466): Statt des Abschreibungsplans zeigt die Seite die Kosten bis heute und das Fertigstellen. Art,
 * Abschreibung und Nutzungsdauer vom Beleg stehen vorbelegt; erst die Fertigstellung legt sie fest und bucht um.
 */

type Asset = Awaited<ReturnType<typeof getAssetDetail>>["asset"];

/** Kosten der Anlage im Bau: erster Beleg und weitere */
const alleKosten = (asset: Asset): KostenZeile[] => [{ date: asset.constructionStart!, amount: asset.cost, documentId: asset.documentId }, ...asset.additions];

export function ConstructionCosts({ asset }: { asset: Asset }) {
  return (
    <section className="card stack" aria-labelledby="bau-heading">
      <h2 id="bau-heading">Im Bau</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Die Kosten stehen bis zur Fertigstellung auf Konto {asset.constructionAccount} und werden noch nicht abgeschrieben.
      </p>
      <KostenTabelle label="Herstellungskosten bisher" kosten={alleKosten(asset)} summe="Herstellungskosten bisher" />
    </section>
  );
}

/**
 * Kosten einer fertiggestellten Anlage im Bau im Abschreibungsplan: Herstellungskosten bis zur Fertigstellung (acquisitionDate)
 * und ihr Tag getrennt, nachträglich sind nur Kosten danach (asCompleted in @haben/core)
 */
export function CompletedCosts({ asset }: { asset: Asset }) {
  const kosten = alleKosten(asset);
  const bis = kosten.filter((k) => k.date <= asset.acquisitionDate);
  const danach = kosten.filter((k) => k.date > asset.acquisitionDate);
  const summe = (liste: KostenZeile[]) => formatEuro(liste.reduce((s, k) => s + k.amount, 0));
  // Die Summe steht im Satz darüber, weil er auch den Tag der Fertigstellung nennt; eine Summenzeile wiederholte sie
  return (
    <>
      <p className="small" style={{ margin: 0 }}>
        Herstellungskosten {summe(bis)}, fertiggestellt am {formatDate(asset.acquisitionDate)}
      </p>
      <KostenTabelle label="Herstellungskosten" kosten={bis} />
      {danach.length > 0 && (
        <>
          <p className="small" style={{ margin: 0 }}>
            Nachträgliche Herstellungskosten {summe(danach)}
          </p>
          <KostenTabelle label="Nachträgliche Herstellungskosten" kosten={danach} />
        </>
      )}
    </>
  );
}

/**
 * Methoden der Fertigstellung: ohne GWG und Sammelposten, die die Belegbuchung festsetzt, und ohne die AfA für Elektrofahrzeuge,
 * die § 7 Abs. 2a EStG nur angeschafften gibt (completionIssues in @haben/core)
 */
export const completionMethodChoices = (kind: AssetKind): AssetMethod[] => methodChoices(kind, true, false);

/** Wie kindPatch im AssetForm: Abschreibung und Nutzungsdauer laut AfA-Tabelle, nur mit Methoden, die die Fertigstellung anbietet */
export function completionKindPatch(kind: AssetKind): { kind: AssetKind; method: AssetMethod; years?: string } {
  const { method, years } = kindPatch(kind);
  const choices = completionMethodChoices(kind);
  return { kind, method: method && choices.includes(method) ? method : choices[0]!, ...(years === undefined ? {} : { years }) };
}

/**
 * Vorbelegung des Formulars: Methode und Nutzungsdauer vom Beleg sind vorläufig. Bietet die Fertigstellung die Methode nicht an,
 * kommen Methode und Jahre der Art (completionKindPatch)
 */
export function completionStart(asset: Pick<Asset, "kind" | "method" | "usefulLifeMonths">): { method: AssetMethod; years: string } {
  if (completionMethodChoices(asset.kind).includes(asset.method)) {
    return { method: asset.method, years: asset.usefulLifeMonths ? String(asset.usefulLifeMonths / 12) : "" };
  }
  const { method, years = "" } = completionKindPatch(asset.kind);
  return { method, years };
}

/** Fehler am Tag der Fertigstellung, wie completionIssues auf dem Server: nicht vor den letzten Kosten, nicht nach heute */
export function completionDateError(date: string, letzteKosten: string, heute: string): string | null {
  if (!date) return "Trag den Tag ein, ab dem die Anlage genutzt werden kann.";
  if (date > heute) return "Die Fertigstellung liegt in der Zukunft; trag sie ein, sobald die Anlage genutzt werden kann.";
  if (date < letzteKosten) return `Die Fertigstellung liegt vor den letzten Kosten vom ${formatDate(letzteKosten)}.`;
  return null;
}

/** Formular „Fertigstellen“ mit Rückfrage; die Umbuchung lässt sich nicht zurücknehmen */
export function CompleteAsset({
  asset,
  busy,
  run,
  setNotice,
}: {
  asset: Asset;
  busy: boolean;
  run: ReturnType<typeof useAction>["run"];
  setNotice: ReturnType<typeof useAction>["setNotice"];
}) {
  const router = useRouter();
  // Mit der Fertigstellung verschwindet die Karte samt Knopf; der Fokus geht dann auf die Meldung (DESIGN.md, Gesperrte Knöpfe)
  const karte = useRef<HTMLElement>(null);
  // Scheitert die Fertigstellung, steht der Fokus wieder dort, wo er vor dem Sperren war
  useFokusNachSperre(busy);
  const { kontenrahmen } = useRouteContext({ from: "/_app" });
  const completeAsset = useServerFn(completeAssetFn);
  const [date, setDate] = useState("");
  const [kind, setKind] = useState<AssetKind>(asset.kind);
  const start = completionStart(asset);
  const [method, setMethod] = useState<AssetMethod>(start.method);
  const [years, setYears] = useState(start.years);
  const [fragen, setFragen] = useState(false);
  const usefulLifeMonths = usesUsefulLife(method) ? parseUsefulLifeMonths(years) : null;
  const letzteKosten = lastCostDate(asset.constructionStart!, asset.additions);
  const heute = germanDay();
  const { form, error, check } = useSubmitCheck({
    date: completionDateError(date, letzteKosten, heute),
    years: usesUsefulLife(method) && !usefulLifeMonths ? "Trag die Nutzungsdauer in Jahren ein, etwa 3 oder 2,5." : null,
  });
  const kosten = constructionCost(asset.cost, asset.additions);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (check()) setFragen(true);
  }

  return (
    <section ref={karte} className="card stack" aria-labelledby="fertig-heading">
      <h2 id="fertig-heading">Fertigstellen</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Fertig ist die Anlage, sobald du sie wie vorgesehen nutzen kannst. Ab dem Monat der Fertigstellung wird sie abgeschrieben; Haben bucht die Kosten dann
        auf das Anlagekonto ihrer Art um.
      </p>
      <form ref={form} noValidate className="stack" onSubmit={submit}>
        <fieldset className="stack fieldset-plain" disabled={busy}>
          <Field label="Fertiggestellt am" error={error("date")}>
            {(control) => <DatumFeld {...control} value={date} onChange={setDate} min={letzteKosten} max={heute} required />}
          </Field>
          <div className="form-row cols-2">
            <Field label="Art" className="asset-wahl">
              {(control) => (
                <Select
                  {...control}
                  value={kind}
                  options={Object.entries(ASSET_KINDS).map(([value, k]) => ({ value, label: k.label }))}
                  onChange={(value) => {
                    const patch = completionKindPatch(value as AssetKind);
                    setKind(patch.kind);
                    setMethod(patch.method);
                    if (patch.years !== undefined) setYears(patch.years);
                  }}
                />
              )}
            </Field>
            <Field label="Abschreibung" className="asset-wahl">
              {(control) => (
                <Select
                  {...control}
                  value={method}
                  options={completionMethodChoices(kind).map((value) => ({ value, label: ASSET_METHODS[value] }))}
                  onChange={(value) => setMethod(value as AssetMethod)}
                />
              )}
            </Field>
          </div>
          {usesUsefulLife(method) && <Nutzungsdauer kind={kind} years={years} onYears={setYears} error={error("years")} />}
          <div className="actions">
            <button type="submit" className="btn btn-primary">
              Fertigstellen
            </button>
          </div>
        </fieldset>
      </form>
      <ConfirmDialog
        open={fragen}
        title={`${asset.name} fertigstellen?`}
        confirmLabel="Fertigstellen"
        facts={[
          { label: "Fertiggestellt am", value: date ? formatDate(date) : "" },
          { label: "Art", value: `${ASSET_KINDS[kind].label} (${assetAccount(kind, method, kontenrahmen)})` },
          { label: "Herstellungskosten", value: formatEuro(kosten), strong: true },
          { label: "Abschreibung", value: `${ASSET_METHODS[method]}${usefulLifeMonths ? `, ${years.replace(".", ",")} Jahre` : ""}` },
        ]}
        onConfirm={() =>
          run(async () => {
            await completeAsset({ data: { id: asset.id, completion: { date, kind, method, usefulLifeMonths } } });
            await router.invalidate({ sync: true });
          }).then((ok) => ok && setNotice(meldungMitFokus("Fertiggestellt und umgebucht.", karte.current)))
        }
        onClose={() => setFragen(false)}
      >
        <p>
          Haben bucht {formatEuro(kosten)} vom Konto {asset.constructionAccount} auf das Anlagekonto {assetAccount(kind, method, kontenrahmen)} um. Die
          Umbuchung lässt sich nicht zurücknehmen; bis zur ersten Abschreibung (AfA) kannst du Abschreibung und Nutzungsdauer noch ändern.
          {method === "degressiv" && " Degressiv gilt der Höchstsatz; den Satz änderst du ebenso bis zur ersten Abschreibung an der Anlage."}
        </p>
      </ConfirmDialog>
    </section>
  );
}
