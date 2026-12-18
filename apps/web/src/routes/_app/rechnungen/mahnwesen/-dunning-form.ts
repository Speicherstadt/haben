import {
  DEFAULT_INTEREST_MARKUP,
  MAHNUNG_PLATZHALTER,
  mahnText,
  dunningAmounts,
  dunningFeeError,
  flatFeeAllowed,
  formatDecimal,
  parseEuro,
  type CustomerType,
  type DunningLevel,
} from "@haben/core";
import { useState } from "react";
import { formatDate } from "../../../../lib/format.ts";
import { placeholderGroups } from "../../../../lib/placeholders.ts";
import { useSubmitCheck } from "../../../../lib/use-submit-check.ts";
import type { getDunningDraft } from "../../../../server/functions/dunning.ts";

export type DunningDraft = Awaited<ReturnType<typeof getDunningDraft>>;

/** Vorschläge einer Stufe, wie sie in den Feldern stehen */
const proposals = ({ texts, fees }: DunningDraft, level: DunningLevel) => ({ ...texts[level], fee: fees[level] ? formatDecimal(fees[level]) : "" });

/** Feld mit Vorschlag: folgt ihm, bis jemand etwas anderes einträgt; steht wieder der Vorschlag darin, folgt es ihm weiter */
function useProposal(proposal: string): [string, (value: string) => void] {
  const [own, setOwn] = useState<string | null>(null);
  return [own ?? proposal, (value) => setOwn(value === proposal ? null : value)];
}

/**
 * Stufe mit Gebühr, Einleitung und Schluss: Eine andere Stufe bringt ihre eigenen Vorschläge mit, selbst Eingetragenes
 * bleibt. Es gelten die Vorschläge vom Öffnen: Lädt die Seite vor der erneuten Rückfrage neu, tauscht sich nichts ungesehen aus
 */
function useDunningLevel(opened: DunningDraft) {
  const [level, chooseLevel] = useState<DunningLevel>(opened.level);
  const proposal = proposals(opened, level);
  const [intro, setIntro] = useProposal(proposal.intro);
  const [closing, setClosing] = useProposal(proposal.closing);
  const [fee, setFee] = useProposal(proposal.fee);
  const before = proposals(opened, opened.level);

  return {
    fields: { level, chooseLevel, intro, setIntro, closing, setClosing, fee, setFee },
    levelChanged: level !== opened.level || intro !== before.intro || closing !== before.closing || fee !== before.fee,
  };
}

/** Zustand des Mahnungseditors: Felder, Forderung, Prüfung und die Eingabe für Vorschau, Entwurf und Erstellen */
export function useDunningForm(draft: DunningDraft) {
  const [opened] = useState(draft);
  const { fields, levelChanged } = useDunningLevel(opened);
  const { level, intro, closing, fee } = fields;
  const { ansprechpartner } = draft.invoice;
  const [dueDate, setDueDate] = useState(draft.dueDate);
  // Einen Text, der kein Datum ist, kennt nur das Feld; `dueDate` bleibt dann der alte Tag
  const [dueDateInvalid, setDueDateInvalid] = useState(false);
  const [interest, setInterest] = useState<CustomerType | "">("");
  // Das Häkchen bleibt gemerkt: Nach einem Umweg über „Verbraucher“ gilt es wieder
  const [flatFeeChecked, setFlatFee] = useState(false);
  const allowed = flatFeeAllowed(interest || null);
  const flatFee = flatFeeChecked && allowed;

  const feeError = dunningFeeError(fee);
  // Eine ungültige Gebühr zählt nirgends: Forderung, Vorschau und Knöpfe gehen von derselben Gebühr aus
  const validFee = feeError === null && fee.trim() ? (parseEuro(fee) ?? 0) : 0;
  const amounts = dunningAmounts({
    open: draft.invoice.open,
    dueDate: draft.invoice.dueDate,
    date: draft.date,
    fee: validFee,
    flatFee,
    interestRate: interest && draft.baseRate !== null ? draft.baseRate + DEFAULT_INTEREST_MARKUP[interest] : null,
  });
  const { form, error, check } = useSubmitCheck({
    dueDate: dueDate > draft.date ? null : `Wähle einen Tag nach dem ${formatDate(draft.date)}.`,
    fee: feeError,
    intro: !mahnText(intro, ansprechpartner).trim() ? "Trag eine Einleitung ein." : null,
  });

  return {
    ...fields,
    placeholders: placeholderGroups(MAHNUNG_PLATZHALTER, { ansprechpartner }),
    ...{ dueDate, setDueDate, setDueDateInvalid, flatFee, setFlatFee, flatFeeAllowed: allowed, interest, setInterest },
    ...{ amounts, form, error, check },
    /** Seit dem Öffnen geändert: Beim Verlassen fragt Haben nach */
    changed: levelChanged || dueDate !== opened.dueDate || dueDateInvalid || flatFeeChecked || interest !== "",
    input: {
      invoiceId: draft.invoice.id,
      level,
      dueDate,
      fee: validFee,
      flatFee,
      interest: interest || null,
      intro,
      closing,
    },
  };
}

export type DunningForm = ReturnType<typeof useDunningForm>;
