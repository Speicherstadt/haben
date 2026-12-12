import { abziehbarerAnteil, compactIban, formatDecimal, formatHundredths, ibanProblem, isKapitalgesellschaft, type Rechtsform } from "@haben/core";
import { getRouteApi, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { useAction } from "../../lib/use-action.ts";
import { emailFehler, useSubmitCheck } from "../../lib/use-submit-check.ts";
import { saveCompany } from "../../server/functions/company.ts";
import { NoticeBanner } from "../NoticeBanner.tsx";
import { ibanAnzeige } from "../IbanInput.tsx";
import { PrivatanteilVorgaben, privatanteilFehler, privatanteilTexte } from "../PrivatanteilVorgaben.tsx";
import { parseSkontoRows, toSkontoRows } from "../SkontoFields.tsx";
import { type FirmaAbschnitt, useOffeneAbschnitte } from "./EinklappAbschnitt.tsx";
import { Bankverbindung } from "./Bankverbindung.tsx";
import { firmaDaten } from "./firma-daten.ts";
import { Handelsregister } from "./Handelsregister.tsx";
import { dunningErrors, Mahnwesen } from "./Mahnwesen.tsx";
import { RechnungenAngebote } from "./RechnungenAngebote.tsx";
import { Anschrift, Postanschrift, postanschriftAus, postanschriftFehler, Unternehmen } from "./Stammdaten.tsx";
import { Steuern, useRegelbesteuerung } from "./Steuern.tsx";

const route = getRouteApi("/_app/einstellungen");

/** Der Abschnitt, in dem das Feld mit diesem Schlüssel (siehe useSubmitCheck) steht; null, wo es keinen einklappbaren gibt */
const abschnittVonFeld = (feld: string): FirmaAbschnitt | null =>
  feld.startsWith("dunning-")
    ? "company-dunning"
    : feld.startsWith("privateShare-")
      ? "company-private"
      : feld.startsWith("postanschrift-")
        ? "company-postanschrift"
        : null;

export function CompanyForm() {
  const { company, issues, letterIssues, locks, regelbesteuerung } = route.useLoaderData();
  const router = useRouter();
  const save = useServerFn(saveCompany);
  const { busy, notice, run } = useAction();
  // Steuert, was nur ein Einzelunternehmen hat: Einkunftsart der EÜR und Privatanteile
  const [rechtsform, setRechtsform] = useState<Rechtsform>(company.rechtsform);
  const gesellschaft = isKapitalgesellschaft(rechtsform);
  const [skontoRows, setSkontoRows] = useState(() => toSkontoRows(company.skonto));
  const [baseRate, setBaseRate] = useState(company.dunning.baseRate === null ? "" : formatHundredths(company.dunning.baseRate));
  const fee = (level: "1" | "2" | "3") => (company.dunning.fees[level] ? formatDecimal(company.dunning.fees[level]) : "");
  const [fees, setFees] = useState({ "1": fee("1"), "2": fee("2"), "3": fee("3") });
  const [email, setEmail] = useState(company.email);
  // USt-IdNr. und IBAN hier, weil die Prüfung beim Speichern sie braucht und das Feld die IBAN formatiert
  const [ustId, setUstId] = useState(company.ustId);
  const [iban, setIban] = useState(ibanAnzeige(company.iban));
  const [privatanteile, setPrivatanteile] = useState(() => privatanteilTexte(company.privateShares));
  const [postanschrift, setPostanschrift] = useState(() => postanschriftAus(company));
  const { abschnitt, aufklappen } = useOffeneAbschnitte(letterIssues.length > 0);
  const regel = useRegelbesteuerung(company, regelbesteuerung);
  const fehler = {
    email: emailFehler(email, "E-Mail"),
    ustId: ustIdFehler(company.ustId, ustId),
    iban: ibanFehler(company.iban, iban),
    ...dunningErrors(baseRate, fees),
    ...privatanteilFehler(privatanteile, gesellschaft),
    ...postanschriftFehler(postanschrift),
    ...regel.fehler,
  };
  const { form: checkScope, error, check } = useSubmitCheck(fehler);

  // Wer zur GmbH oder UG wechselt, hat die Pflichtangaben noch nicht eingetragen: Das Handelsregister steht dann offen
  function wechseln(neu: Rechtsform) {
    if ((isKapitalgesellschaft(neu) || neu === "ek") && neu !== rechtsform) aufklappen(["company-register"]);
    setRechtsform(neu);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Vor der Prüfung aufklappen: In einem zugeklappten Abschnitt fände der Fokus das Feld mit dem Fehler nicht
    const mitFehler = Object.entries(fehler).flatMap(([feld, text]) => (text ? (abschnittVonFeld(feld) ?? []) : []));
    if (mitFehler.length > 0) flushSync(() => aufklappen(mitFehler));
    if (!check()) return;
    const form = new FormData(event.currentTarget);
    const skonto = parseSkontoRows(skontoRows);
    void run(async () => {
      if (!skonto.valid) throw new Error("Skonto: je Stufe einen Satz (z. B. 2) und eine Frist in Tagen angeben.");
      await save({ data: firmaDaten({ form, company, rechtsform, skonto: skonto.stufen, fees, privatanteile }) });
      await router.invalidate();
    }, "Firmendaten gespeichert.");
  }

  return (
    <form ref={checkScope} className="card form-card" onSubmit={onSubmit} aria-labelledby="company-heading" noValidate>
      <div className="form-card-head">
        <h2 id="company-heading">Firmendaten</h2>
        {issues.length > 0 && <div className="banner">Für ELSTER fehlt noch: {issues.join(", ")}.</div>}
      </div>

      <Unternehmen company={company} eingetragen={rechtsform === "ek"} email={email} onEmail={setEmail} error={error} />

      <Anschrift company={company} />
      <Postanschrift company={company} werte={postanschrift} onWerte={setPostanschrift} error={error} {...abschnitt("company-postanschrift")} />

      {(gesellschaft || rechtsform === "ek") && (
        <Handelsregister company={company} einzelkaufmann={rechtsform === "ek"} letterIssues={letterIssues} {...abschnitt("company-register")} />
      )}

      <Steuern company={company} locks={locks} rechtsform={rechtsform} onRechtsform={wechseln} ustId={ustId} onUstId={setUstId} regel={regel} error={error} />

      <Bankverbindung company={company} iban={iban} onIban={setIban} error={error} />

      <RechnungenAngebote company={company} skontoRows={skontoRows} onSkonto={setSkontoRows} />

      {!gesellschaft && (
        <PrivatanteilVorgaben
          texte={privatanteile}
          abzug={abziehbarerAnteil(company, null) > 0}
          onChange={setPrivatanteile}
          error={error}
          {...abschnitt("company-private")}
        />
      )}

      <Mahnwesen company={company} baseRate={baseRate} onBaseRate={setBaseRate} fees={fees} onFees={setFees} error={error} {...abschnitt("company-dunning")} />

      <NoticeBanner notice={notice} />
      <div className="actions form-footer">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Speichern
        </button>
      </div>
    </form>
  );
}

/**
 * Wie der Server (firma-daten.ts sendet die Nummer nur ohne Leerzeichen, companySchema prüft sie): Die eigene
 * USt-IdNr. vergibt das Bundeszentralamt für Steuern, immer DE und neun Ziffern. Eine gespeicherte, die nicht
 * passt, hält das Speichern anderer Felder nicht auf (#914).
 */
function ustIdFehler(bisher: string, ustId: string): string | null {
  const wieGesendet = (nummer: string) => nummer.trim().toUpperCase().replace(/\s/g, "");
  if (wieGesendet(bisher) === wieGesendet(ustId)) return null;
  const nummer = wieGesendet(ustId);
  return nummer === "" || /^DE\d{9}$/.test(nummer) ? null : "USt-IdNr. muss mit DE beginnen und 9 Ziffern haben.";
}

/** Wie der Server (saveCompanyIn): Prüfziffer und Länge, eine gespeicherte, die nicht passt, hält das Speichern nicht auf */
function ibanFehler(bisher: string, iban: string): string | null {
  if (compactIban(bisher) === compactIban(iban)) return null;
  return ibanProblem(iban);
}
