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
import { Link, useRouteContext, useRouter } from "@tanstack/react-router";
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

/*
 * Anlage im Bau (#3466): Statt des Abschreibungsplans zeigt die Seite die Kosten bis heute und das Fertigstellen. Art,
 * Abschreibung und Nutzungsdauer vom Beleg stehen vorbelegt; erst die Fertigstellung legt sie fest und bucht um.
 */

type Asset = Awaited<ReturnType<typeof getAssetDetail>>["asset"];

/** Die Kosten der Anlage im Bau mit ihren Belegen */
type Kosten = { date: string; amount: number; documentId: string | null; documentAssetNumber?: number };

/** Kosten der Anlage im Bau: erster Beleg und weitere */
const alleKosten = (asset: Asset): Kosten[] => [{ date: asset.constructionStart!, amount: asset.cost, documentId: asset.documentId }, ...asset.additions];

function KostenListe({ titel, kosten }: { titel: string; kosten: Kosten[] }) {
  return (
    <div className="small">
      {titel}:
      <ul style={{ margin: 0, paddingLeft: 20 }}>
        {kosten.map((k) => (
          <li key={`${k.documentId}-${k.documentAssetNumber ?? 0}-${k.date}`}>
            {formatEuro(k.amount)},{" "}
            {k.documentId ? (
              <Link to="/belege/$id" params={{ id: k.documentId }}>
                Beleg vom {formatDate(k.date)}
              </Link>
            ) : (
              formatDate(k.date)
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ConstructionCosts({ asset }: { asset: Asset }) {
  return (
    <section className="card stack" aria-labelledby="bau-heading">
      <h2 id="bau-heading">Im Bau</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Die Kosten stehen bis zur Fertigstellung auf Konto {asset.constructionAccount} und werden noch nicht abgeschrieben.
      </p>
      <KostenListe titel={`Herstellungskosten bisher ${formatEuro(constructionCost(asset.cost, asset.additions))}`} kosten={alleKosten(asset)} />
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
  const summe = (liste: Kosten[]) => formatEuro(liste.reduce((s, k) => s + k.amount, 0));
  return (
    <>
      <KostenListe titel={`Herstellungskosten ${summe(bis)}, fertiggestellt am ${formatDate(asset.acquisitionDate)}`} kosten={bis} />
      {danach.length > 0 && <KostenListe titel={`Nachträgliche Herstellungskosten ${summe(danach)}`} kosten={danach} />}
    </>
  );
}

/** Wie kindPatch im AssetForm: Abschreibung und Nutzungsdauer laut AfA-Tabelle, nur mit Methoden, die die Fertigstellung anbietet */
export function completionKindPatch(kind: AssetKind, elektroOffered: boolean): { kind: AssetKind; method: AssetMethod; years?: string } {
  const { method, years } = kindPatch(kind);
  const choices = methodChoices(kind, true, elektroOffered);
  return { kind, method: method && choices.includes(method) ? method : choices[0]!, ...(years === undefined ? {} : { years }) };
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
  elektroOffered,
  busy,
  run,
  setNotice,
}: {
  asset: Asset;
  elektroOffered: boolean;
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
  const [method, setMethod] = useState<AssetMethod>(asset.method);
  const [years, setYears] = useState(asset.usefulLifeMonths ? String(asset.usefulLifeMonths / 12) : "");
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
                    const patch = completionKindPatch(value as AssetKind, elektroOffered);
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
                  // GWG und Sammelposten setzt die Belegbuchung fest, nicht die Fertigstellung
                  options={methodChoices(kind, true, elektroOffered).map((value) => ({ value, label: ASSET_METHODS[value] }))}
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
