import { ASSET_KINDS, ASSET_METHODS, type AssetKind, type AssetMethod, formatEuro, herstellungskosten, letzteKosten, usesUsefulLife } from "@haben/core";
import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useState } from "react";
import { AnlageDatumFeld } from "../../../components/AnlageDatumFeld.tsx";
import { methodChoices } from "../../../components/AssetFormTeile.tsx";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { Field } from "../../../components/Field.tsx";
import { Nutzungsdauer } from "../../../components/Nutzungsdauer.tsx";
import { Select } from "../../../components/Select.tsx";
import { formatDate, parseUsefulLifeMonths } from "../../../lib/format.ts";
import type { useAction } from "../../../lib/use-action.ts";
import { useSubmitCheck } from "../../../lib/use-submit-check.ts";
import { fertigstellenFn, type getAssetDetail } from "../../../server/functions/assets.ts";

/*
 * Anlage im Bau (#3466): Statt des Abschreibungsplans zeigt die Seite die Kosten bis heute und das Fertigstellen. Art,
 * Abschreibung und Nutzungsdauer vom Beleg stehen vorbelegt; erst die Fertigstellung legt sie fest und bucht um.
 */

type Asset = Awaited<ReturnType<typeof getAssetDetail>>["asset"];

/** Die Kosten der Anlage im Bau mit ihren Belegen */
export function KostenImBau({ asset }: { asset: Asset }) {
  const kosten = [{ date: asset.constructionStart!, amount: asset.cost, documentId: asset.documentId }, ...asset.additions];
  return (
    <section className="card stack" aria-labelledby="bau-heading">
      <h2 id="bau-heading">Im Bau</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Die Kosten stehen bis zur Fertigstellung auf Konto {asset.constructionAccount} und werden noch nicht abgeschrieben.
      </p>
      <div className="small">
        Herstellungskosten bisher {formatEuro(herstellungskosten(asset.cost, asset.additions))}:
        <ul style={{ margin: 0, paddingLeft: 20 }}>
          {kosten.map((k) => (
            <li key={`${k.documentId}-${k.date}-${k.amount}`}>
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
    </section>
  );
}

/** Formular „Fertigstellen“ mit Rückfrage; die Umbuchung lässt sich nicht zurücknehmen */
export function Fertigstellen({
  asset,
  elektroOffered,
  busy,
  run,
}: {
  asset: Asset;
  elektroOffered: boolean;
  busy: boolean;
  run: ReturnType<typeof useAction>["run"];
}) {
  const router = useRouter();
  const fertigstellen = useServerFn(fertigstellenFn);
  const [date, setDate] = useState("");
  const [kind, setKind] = useState<AssetKind>(asset.kind);
  const [method, setMethod] = useState<AssetMethod>(asset.method);
  const [years, setYears] = useState(asset.usefulLifeMonths ? String(asset.usefulLifeMonths / 12) : "");
  const [fragen, setFragen] = useState(false);
  const usefulLifeMonths = usesUsefulLife(method) ? parseUsefulLifeMonths(years) : null;
  const { form, error, check } = useSubmitCheck({
    date: date ? null : "Trag den Tag ein, ab dem die Anlage genutzt werden kann.",
    years: usesUsefulLife(method) && !usefulLifeMonths ? "Trag die Nutzungsdauer in Jahren ein, etwa 3 oder 2,5." : null,
  });
  const kosten = herstellungskosten(asset.cost, asset.additions);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (check()) setFragen(true);
  }

  return (
    <section className="card stack" aria-labelledby="fertig-heading">
      <h2 id="fertig-heading">Fertigstellen</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Fertig ist die Anlage, sobald du sie wie vorgesehen nutzen kannst. Ab dem Monat der Fertigstellung wird sie abgeschrieben; Haben bucht die Kosten dann
        auf das Anlagekonto ihrer Art um.
      </p>
      <form ref={form} noValidate className="stack" onSubmit={submit}>
        <fieldset className="stack fieldset-plain" disabled={busy}>
          <Field label="Fertiggestellt am" error={error("date")}>
            {(control) => (
              <AnlageDatumFeld {...control} value={date} onChange={setDate} min={letzteKosten(asset.constructionStart!, asset.additions)} required />
            )}
          </Field>
          <div className="form-row cols-2">
            <Field label="Art" className="asset-wahl">
              {(control) => (
                <Select
                  {...control}
                  value={kind}
                  options={Object.entries(ASSET_KINDS).map(([value, k]) => ({ value, label: k.label }))}
                  onChange={(value) => setKind(value as AssetKind)}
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
          { label: "Herstellungskosten", value: formatEuro(kosten), strong: true },
          { label: "Abschreibung", value: `${ASSET_METHODS[method]}${usefulLifeMonths ? `, ${years.replace(".", ",")} Jahre` : ""}` },
        ]}
        onConfirm={() =>
          run(async () => {
            await fertigstellen({ data: { id: asset.id, fertigstellung: { date, kind, method, usefulLifeMonths } } });
            await router.invalidate({ sync: true });
          }, "Fertiggestellt und umgebucht.")
        }
        onClose={() => setFragen(false)}
      >
        <p>
          Haben bucht {formatEuro(kosten)} vom Konto {asset.constructionAccount} auf das Anlagekonto der Art um. Die Umbuchung lässt sich nicht zurücknehmen;
          bis zur ersten AfA kannst du Abschreibung und Nutzungsdauer noch ändern.
        </p>
      </ConfirmDialog>
    </section>
  );
}
