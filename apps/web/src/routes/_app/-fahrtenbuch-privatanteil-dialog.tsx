import { CAR_COST_SHARES, type CarCostShare, isZmJahr, type TripLogCosts, type VatPeriod } from "@haben/core";
import { useServerFn } from "@tanstack/react-start";
import { type FormEvent, useRef, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { Field } from "../../components/Field.tsx";
import { FormDialog } from "../../components/FormDialog.tsx";
import { GbrPartnerSelect } from "../../components/GbrPartnerSelect.tsx";
import { NoticeBanner } from "../../components/NoticeBanner.tsx";
import { Optionsfelder } from "../../components/Optionsfelder.tsx";
import { Select } from "../../components/Select.tsx";
import { MAX_TEXT } from "../../lib/fahrtenbuch.ts";
import { useAction } from "../../lib/use-action.ts";
import { useSubmitCheck } from "../../lib/use-submit-check.ts";
import { bookPrivateUseFn, previewPrivateUseFn } from "../../server/functions/fahrtenbuch.ts";
import type { PrivateUseOverview, PrivateUsePlan } from "../../server/modules/fahrtenbuch/index.ts";
import type { Fahrzeug } from "./-fahrtenbuch-fahrzeug.tsx";
import {
  fragtNachKauf,
  kostenText,
  neuerPrivatanteil,
  privatanteilBuchung,
  type PrivatanteilEingabe,
  privatanteilFehler,
  privatanteilRechnung,
} from "./-fahrtenbuch-privatanteil-eingabe.ts";
import { vorschauFakten, vorschauHinweise, zeitraumName } from "./-fahrtenbuch-privatanteil-vorschau.ts";

type FelderProps = {
  eingabe: PrivatanteilEingabe;
  aendern: (neu: Partial<PrivatanteilEingabe>) => void;
  error: (feld: keyof ReturnType<typeof privatanteilFehler>) => string | undefined;
  overview: PrivateUseOverview;
};

const KOSTEN: readonly { feld: keyof TripLogCosts; label: string }[] = [
  { feld: "runningWithVat", label: "Laufende Kosten mit Vorsteuer, netto (€)" },
  { feld: "runningWithoutVat", label: "Laufende Kosten ohne Vorsteuer (€)" },
  { feld: "leasingWithVat", label: "Leasingraten mit Vorsteuer, netto (€)" },
  { feld: "leasingWithoutVat", label: "Leasingraten ohne Vorsteuer (€)" },
];
const KOSTEN_KLEINUNTERNEHMER: typeof KOSTEN = [
  { feld: "runningWithoutVat", label: "Laufende Kosten, brutto (€)" },
  { feld: "leasingWithoutVat", label: "Leasingraten, brutto (€)" },
];

const ANSAETZE = CAR_COST_SHARES.map((value) => ({
  value: String(value),
  label: { 10000: "In voller Höhe", 5000: "Zur Hälfte", 2500: "Zu einem Viertel" }[value],
}));

const VORSTEUER = [
  { value: "ja", label: "Ja" },
  { value: "nein", label: "Nein" },
] as const;

function KostenFelder({ eingabe, aendern, error, overview }: FelderProps) {
  return (
    <>
      <p className="small muted" style={{ margin: 0 }}>
        Laufende Kosten sind etwa Strom oder Kraftstoff, Wartung, Versicherung und Steuer. Trag ein, was auf dieses Fahrzeug und diesen Zeitraum entfällt, ohne
        Kosten nur für Privatfahrten, etwa Maut im Urlaub.
        {overview.hasAsset && " Die AfA rechnet Haben dazu."}
      </p>
      <div className="form-row cols-2">
        {(overview.withVat ? KOSTEN : KOSTEN_KLEINUNTERNEHMER).map(({ feld, label }) => (
          <Field key={feld} label={label} error={error(feld)}>
            {(control) => (
              <input
                {...control}
                inputMode="decimal"
                className="num"
                autoComplete="off"
                placeholder="0,00"
                value={kostenText(eingabe, feld, overview)}
                onChange={(e) => aendern({ costs: { ...eingabe.costs, [feld]: e.target.value } })}
              />
            )}
          </Field>
        ))}
      </div>
    </>
  );
}

function AnsatzFelder({ eingabe, aendern, error, overview }: FelderProps) {
  return (
    <>
      <Field
        label="AfA und Leasingraten zählen"
        hint="Weniger als voll nur bei Elektro- und bestimmten Hybridautos, angeschafft 2019 bis 2030 (§ 6 Abs. 1 Nr. 4 Satz 3 EStG)."
      >
        {(control) => (
          <Select {...control} value={String(eingabe.costShare)} options={ANSAETZE} onChange={(v) => aendern({ costShare: Number(v) as CarCostShare })} />
        )}
      </Field>
      {fragtNachKauf(overview) && (
        <Optionsfelder
          label="Beim Kauf Vorsteuer gezogen"
          options={VORSTEUER}
          value={eingabe.inputVat === null ? null : eingabe.inputVat ? "ja" : "nein"}
          onChange={(wahl) => aendern({ inputVat: wahl === "ja" })}
          error={error("inputVat")}
        />
      )}
    </>
  );
}

function NotizFeld({ eingabe, aendern, error }: FelderProps) {
  return (
    <Field label="Herkunft der Kosten" error={error("note")} hint="Bleibt mit der Buchung gespeichert, damit sich die Summen später prüfen lassen.">
      {(control) => (
        <textarea
          {...control}
          required
          rows={2}
          maxLength={MAX_TEXT}
          placeholder="Konten Kfz-Kosten und Kfz-Versicherung, Januar bis März"
          value={eingabe.note}
          onChange={(e) => aendern({ note: e.target.value })}
        />
      )}
    </Field>
  );
}

function zeitraumHinweis(period: VatPeriod, { postings }: PrivateUseOverview): string {
  if (!isZmJahr(period)) return "So lang wie dein Voranmeldungszeitraum. Zum Jahresende gleicht das ganze Jahr Unterschiede aus.";
  return postings.some((p) => !p.reversed)
    ? "Trag die Kosten des ganzen Jahres ein. Gebucht wird nur der Unterschied zu den schon gebuchten Zeiträumen."
    : "Trag die Kosten des ganzen Jahres ein.";
}

function Eingabefelder(felder: FelderProps) {
  const { eingabe, aendern, error, overview } = felder;
  const { year, periods, gbrPartners } = overview;
  return (
    <>
      <Field label="Zeitraum" hint={zeitraumHinweis({ year, month: eingabe.month }, overview)}>
        {(control) => (
          <Select
            {...control}
            value={String(eingabe.month)}
            options={periods.map((month) => ({ value: String(month), label: zeitraumName({ year, month }) }))}
            onChange={(month) => aendern({ month: Number(month) })}
          />
        )}
      </Field>
      <KostenFelder {...felder} />
      <AnsatzFelder {...felder} />
      {gbrPartners && (
        <GbrPartnerSelect
          partners={gbrPartners}
          value={eingabe.gbrPartnerNumber}
          onChange={(gbrPartnerNumber) => aendern({ gbrPartnerNumber })}
          error={error("partner")}
        />
      )}
      <NotizFeld {...felder} />
    </>
  );
}

/** Privatanteil eines Zeitraums eingeben, rechnen lassen und nach der Rückfrage buchen */
export function PrivatanteilDialog({
  fahrzeug,
  overview,
  onClose,
  onDone,
}: {
  fahrzeug: Fahrzeug;
  overview: PrivateUseOverview;
  onClose: () => void;
  onDone: (meldung: string) => Promise<void>;
}) {
  const preview = useServerFn(previewPrivateUseFn);
  const book = useServerFn(bookPrivateUseFn);
  const { busy, notice, run } = useAction();
  const [eingabe, setEingabe] = useState(() => neuerPrivatanteil(overview));
  const [plan, setPlan] = useState<PrivateUsePlan | null>(null);
  const absenden = useRef<HTMLButtonElement>(null);
  const { form, error, check } = useSubmitCheck(privatanteilFehler(eingabe, overview));
  const period = { year: overview.year, month: eingabe.month };
  const partner = overview.gbrPartners?.find((p) => p.number === eingabe.gbrPartnerNumber)?.name;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    void run(async () => setPlan(await preview({ data: privatanteilRechnung(fahrzeug.id, eingabe, overview) })));
  }

  function buchen() {
    void run(async () => {
      await book({ data: privatanteilBuchung(fahrzeug.id, eingabe, overview) });
      await onDone(`Privatanteil für ${zeitraumName(period)} gebucht.`);
    });
  }

  const titel = `Privatanteil für ${fahrzeug.name} buchen`;
  return (
    <>
      <FormDialog open title={titel} onClose={onClose} gesperrt={busy}>
        <form ref={form} noValidate onSubmit={onSubmit} aria-label={titel}>
          <Eingabefelder eingabe={eingabe} aendern={(neu) => setEingabe((alt) => ({ ...alt, ...neu }))} error={error} overview={overview} />
          <NoticeBanner notice={notice} />
          <div className="actions">
            <button type="button" className="btn" onClick={onClose} disabled={busy}>
              Abbrechen
            </button>
            <button ref={absenden} type="submit" className="btn btn-primary" disabled={busy}>
              Berechnen
            </button>
          </div>
        </form>
      </FormDialog>
      {plan && (
        <ConfirmDialog
          open
          title={`${titel}?`}
          facts={vorschauFakten(period, plan, partner)}
          confirmLabel="Buchen"
          onConfirm={buchen}
          onClose={() => setPlan(null)}
          fokusDanach={absenden}
        >
          {vorschauHinweise(plan, overview.hasReference).map((text) => (
            <p key={text}>{text}</p>
          ))}
        </ConfirmDialog>
      )}
    </>
  );
}
