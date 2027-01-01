import { germanDay, isEinzelunternehmen, isKapitalgesellschaft } from "@haben/core";
import { useRouter, getRouteApi } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import type { FormEvent } from "react";
import { DatumFeld } from "../../components/DatumFeld.tsx";
import { NoticeBanner } from "../../components/NoticeBanner.tsx";
import { useAction } from "../../lib/use-action.ts";
import type { TaxpayerPerson } from "../../server/db/schema.ts";
import type { Company } from "../../server/modules/stammdaten/index.ts";
import { saveTaxpayerData } from "../../server/functions/company.ts";
import { Field } from "../../components/Field.tsx";
import { nachPruefung } from "../../lib/felder-pruefen.ts";

const route = getRouteApi("/_app/einstellungen");

function PersonFields({ person }: { person: TaxpayerPerson | undefined }) {
  const id = (name: string) => `a-${name}`;
  return (
    <>
      <div className="form-row cols-2">
        <Field label="Anrede">
          {(control) => (
            <select {...control} name={id("anrede")} defaultValue={person?.anrede ?? "Herrn"}>
              <option value="Herrn">Herr</option>
              <option value="Frau">Frau</option>
            </select>
          )}
        </Field>
        <Field label="Steuer-ID">
          {(control) => (
            <input
              {...control}
              name={id("idnr")}
              inputMode="numeric"
              defaultValue={person?.idnr ?? ""}
              placeholder="11 Ziffern"
              autoComplete="off"
              className="mono"
            />
          )}
        </Field>
      </div>
      <div className="form-row cols-2">
        <Field label="Vorname">{(control) => <input {...control} name={id("vorname")} defaultValue={person?.vorname ?? ""} />}</Field>
        <Field label="Nachname">{(control) => <input {...control} name={id("name")} defaultValue={person?.name ?? ""} />}</Field>
      </div>
      <div className="form-row cols-2">
        <Field label="Geburtsdatum">
          {(control) => <DatumFeld {...control} name={id("geburtsdatum")} max={germanDay(new Date())} defaultValue={person?.geburtsdatum ?? ""} />}
        </Field>
      </div>
    </>
  );
}

type Haken = { name: "keineVorauszahlungen" | "keineGewerbesteuerVorauszahlungen"; steuer: string };

/** Zu welchen Steuern sich die Hinweise abstellen lassen, wie `vorauszahlungsSteuern` in finanzamt/fristen-arten.ts */
export function vorauszahlungsHaken({ rechtsform, einkunftsart, taxpayer }: Pick<Company, "rechtsform" | "einkunftsart" | "taxpayer">): Haken[] {
  const kapitalgesellschaft = isKapitalgesellschaft(rechtsform);
  return [
    ...(isEinzelunternehmen(rechtsform) && taxpayer.a ? [{ name: "keineVorauszahlungen" as const, steuer: "Einkommensteuer" }] : []),
    ...(kapitalgesellschaft ? [{ name: "keineVorauszahlungen" as const, steuer: "Körperschaftsteuer" }] : []),
    ...(kapitalgesellschaft || einkunftsart === "gewerbe" ? [{ name: "keineGewerbesteuerVorauszahlungen" as const, steuer: "Gewerbesteuer" }] : []),
  ];
}

/** Je Steuer ein Haken „Keine …-Vorauszahlungen festgesetzt“ mit gemeinsamem Hinweis */
export function VorauszahlungsFelder({ haken, taxpayer }: { haken: Haken[]; taxpayer: Company["taxpayer"] }) {
  if (haken.length === 0) return null;
  return (
    <div className="form-section">
      <div className="stack checkbox-hinted" style={{ gap: 8 }}>
        {haken.map(({ name, steuer }) => (
          <label key={name} className="checkbox">
            <input type="checkbox" name={name} defaultChecked={taxpayer[name] ?? false} aria-describedby="keine-vorauszahlungen-hint" />
            <span>Keine {steuer}-Vorauszahlungen festgesetzt</span>
          </label>
        ))}
        <span id="keine-vorauszahlungen-hint" className="field-hint">
          Ohne Haken steht je Quartal ein Hinweis im Fristenkalender. Das ist nur eine Erinnerung: Ob und wie viel zu zahlen ist, steht im
          Vorauszahlungsbescheid. Mit Haken schreibt auch die Liquiditätsvorschau frühere Zahlungen nicht fort.
        </span>
      </div>
    </div>
  );
}

/**
 * Persönliche Angaben für ELSTER: Nachrichten, Postfach, Bankverbindung ändern. Im Einzelunternehmen nennt der Name die
 * Anlage S bzw. G in Mein ELSTER. Die Haken zu den Vorauszahlungen steuern den Fristenkalender.
 */
export function TaxpayerForm() {
  const { company } = route.useLoaderData();
  const taxpayer = company.taxpayer;
  const istPerson = isEinzelunternehmen(company.rechtsform);
  const vorauszahlungen = vorauszahlungsHaken(company);
  const router = useRouter();
  const save = useServerFn(saveTaxpayerData);
  const { busy, notice, run } = useAction();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const a =
      !text("a-idnr") && !text("a-vorname") && !text("a-name")
        ? undefined
        : {
            anrede: text("a-anrede") === "Frau" ? ("Frau" as const) : ("Herrn" as const),
            idnr: text("a-idnr"),
            vorname: text("a-vorname"),
            name: text("a-name"),
            geburtsdatum: text("a-geburtsdatum"),
          };
    void run(async () => {
      await save({
        // Nur true ablegen: false wirkt in fristen-arten.ts wie ein fehlendes Feld, ein false hätte dort keine Bedeutung
        data: { a, ...Object.fromEntries(vorauszahlungen.map(({ name }) => [name, form.get(name) === "on" ? true : undefined])) },
      });
      await router.invalidate();
    }, "Persönliche Angaben gespeichert.");
  }

  return (
    <form noValidate className="card form-card" onSubmit={nachPruefung(onSubmit)} aria-labelledby="taxpayer-heading">
      <div className="form-card-head">
        <h2 id="taxpayer-heading">Persönliche Angaben</h2>
        <p className="small muted">
          {istPerson
            ? "Für Nachrichten an das Finanzamt, das Postfach und die Änderung der Bankverbindung über ELSTER. Am Namen erkennt die Erweiterung deine Anlage in Mein ELSTER."
            : `Für Nachrichten an das Finanzamt, das Postfach und die Änderung der Bankverbindung über ELSTER${vorauszahlungen.length > 0 ? ", dazu die Hinweise auf Vorauszahlungen" : ""}.`}
        </p>
      </div>
      <section className="form-section" aria-labelledby="taxpayer-a">
        <h3 id="taxpayer-a">{company.rechtsform === "gbr" ? "Ansprechperson" : "Steuerpflichtige Person"}</h3>
        <PersonFields person={taxpayer.a} />
      </section>
      <VorauszahlungsFelder haken={vorauszahlungen} taxpayer={taxpayer} />
      <NoticeBanner notice={notice} />
      <div className="actions form-footer">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Speichern
        </button>
      </div>
    </form>
  );
}
