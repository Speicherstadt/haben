import { useState } from "react";
import type { readForeignInvoice } from "../server/functions/fremdrechnung.ts";
import { Field } from "./Field.tsx";

/*
 * Empfänger hinter einem Sammelkontakt (#4484) bei einem PDF ohne E-Rechnung: freiwillig, vorbelegt aus den Angaben der
 * REST-API. Mit E-Rechnung liest ihn der Server aus der Datei.
 */

type Proposal = Awaited<ReturnType<typeof readForeignInvoice>>["proposal"];

/** Anschrift und E-Mail der Angaben gehören zu ihrem Namen; ein geänderter Name steht allein */
export function empfaengerAngabe({ from, buyerContact }: Pick<Proposal, "from" | "buyerContact">, name: string, sammelkontakt: boolean) {
  if (!sammelkontakt || from !== null || !name.trim()) return undefined;
  if (name !== buyerContact?.name) return { name };
  const { strasse, plz, ort, land, email } = buyerContact;
  return { name, strasse, plz, ort, land, email };
}

export function useEmpfaenger(proposal: Proposal) {
  const [name, setName] = useState(proposal.buyerContact?.name ?? "");
  const ausDatei = proposal.from !== null;
  const angabe = (sammelkontakt: boolean) => empfaengerAngabe(proposal, name, sammelkontakt);
  return { name, setName, ausDatei, angabe, anzeige: ausDatei ? proposal.buyerName : name };
}

export function EmpfaengerFeld({ empfaenger }: { empfaenger: ReturnType<typeof useEmpfaenger> }) {
  if (empfaenger.ausDatei) return null;
  return (
    <Field label="Empfänger" hint="Freiwillig: an wen die Rechnung ging. Steht in Listen und Buchungstext in Klammern hinter dem Sammelkontakt.">
      {(control) => <input {...control} value={empfaenger.name} maxLength={200} onChange={(e) => empfaenger.setName(e.target.value)} />}
    </Field>
  );
}
