import { useState } from "react";
import type { readForeignInvoice } from "../server/functions/fremdrechnung.ts";
import { Field } from "./Field.tsx";

/*
 * Empfänger hinter einem Sammelkontakt (#4484) bei einem PDF ohne E-Rechnung: freiwillig, vorbelegt aus den Angaben der
 * REST-API. Mit E-Rechnung liest ihn der Server aus der Datei.
 */

type Proposal = Awaited<ReturnType<typeof readForeignInvoice>>["proposal"];

export function useEmpfaenger(proposal: Proposal) {
  const vorschlag = proposal.buyerContact;
  const [name, setName] = useState(vorschlag?.name ?? "");
  const ausDatei = proposal.from !== null;
  /** Anschrift und E-Mail der Angaben gehören zu ihrem Namen; ein geänderter Name steht allein */
  function angabe(sammelkontakt: boolean) {
    if (!sammelkontakt || ausDatei || !name.trim()) return undefined;
    if (name !== vorschlag?.name) return { name };
    const { strasse, plz, ort, land, email } = vorschlag;
    return { name, strasse, plz, ort, land, email };
  }
  return { name, setName, ausDatei, angabe, anzeige: ausDatei ? proposal.buyerName : name };
}

export function EmpfaengerFeld({ empfaenger }: { empfaenger: ReturnType<typeof useEmpfaenger> }) {
  if (empfaenger.ausDatei) return null;
  return (
    <Field label="Empfänger" hint="Freiwillig: an wen die Rechnung ging. Steht in den Listen in Klammern hinter dem Sammelkontakt.">
      {(control) => <input {...control} value={empfaenger.name} maxLength={200} onChange={(e) => empfaenger.setName(e.target.value)} />}
    </Field>
  );
}
