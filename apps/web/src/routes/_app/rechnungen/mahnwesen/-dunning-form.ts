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

/** Feld mit Vorschlag: folgt ihm, bis jemand etwas anderes einträgt; danach bleibt das Eigene stehen, auch ein geleertes Feld */
function useProposal(proposal: string) {
  const [own, setOwn] = useState<string | null>(null);
  return { value: own ?? proposal, set: (value: string) => setOwn(value === proposal ? null : value), changed: own !== null };
}

/** Stufe mit Gebühr, Einleitung und Schluss: Eine andere Stufe bringt ihre eigenen Vorschläge mit, selbst Eingetragenes bleibt */
function useDunningLevel(draft: DunningDraft) {
  const [level, chooseLevel] = useState<DunningLevel>(draft.level);
  const [openedLevel] = useState(draft.level);
  const intro = useProposal(draft.texts[level].intro);
  const closing = useProposal(draft.texts[level].closing);
  const fee = useProposal(draft.fees[level] ? formatDecimal(draft.fees[level]) : "");
  const { ansprechpartner } = draft.invoice;

  return {
    ...{ level, chooseLevel, intro: intro.value, setIntro: intro.set, closing: closing.value, setClosing: closing.set, fee: fee.value, setFee: fee.set },
    placeholders: placeholderGroups(MAHNUNG_PLATZHALTER, { ansprechpartner }),
    introMissing: !mahnText(intro.value, ansprechpartner).trim(),
    levelChanged: level !== openedLevel || intro.changed || closing.changed || fee.changed,
  };
}

/** Zustand des Mahnungseditors: Felder, Forderung, Prüfung und die Eingabe für Vorschau, Entwurf und Erstellen */
export function useDunningForm(draft: DunningDraft) {
  const { introMissing, levelChanged, ...fields } = useDunningLevel(draft);
  const { level, intro, closing, fee } = fields;
  const [dueDate, setDueDate] = useState(draft.dueDate);
  const [openedDueDate] = useState(draft.dueDate);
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
    intro: introMissing ? "Trag eine Einleitung ein." : null,
  });

  return {
    ...fields,
    ...{ dueDate, setDueDate, flatFee, setFlatFee, flatFeeAllowed: allowed, interest, setInterest },
    ...{ amounts, form, error, check },
    /** Seit dem Öffnen geändert: Beim Verlassen fragt Haben nach */
    changed: levelChanged || dueDate !== openedDueDate || flatFeeChecked || interest !== "",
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
