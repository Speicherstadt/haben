import { useServerFn } from "@tanstack/react-start";
import { mitVoranmeldungFrage } from "../../lib/voranmeldung-rueckfrage.ts";
import {
  allocateProviderFees,
  markBankTransactionPrivate,
  neutralizeBankTransactions,
  reverseBankNeutralization,
  reverseTransactionAllocation,
  saveAllocationNoteFn,
  transferBetweenAccounts,
  unmarkBankTransactionPrivate,
} from "../../server/functions/bank.ts";
import { uploadAllocationFile } from "../../server/functions/bank-beleg.ts";
import { allocatePaymentAndFee } from "../../server/functions/bank-gebuehr.ts";
import {
  allocateDirectDebitBatchFn,
  allocateDirectDebitReturnFn,
  allocateTransaction,
  allocateTransactionWithRest,
  splitTransaction,
} from "../../server/functions/bank-zuordnen.ts";
import { decideBankDuplicate, markiereBankDublette, sucheDublettenOriginale } from "../../server/functions/bank-dubletten.ts";
import { bookAndAllocateDauerbelegFn } from "../../server/functions/dauerbelege.ts";

/** Die Server-Aufrufe, mit denen die Zuordnung eines Bankumsatzes bucht */
export function useZuordnungsAufrufe() {
  return {
    uploadFileFn: useServerFn(uploadAllocationFile),
    saveNoteFn: useServerFn(saveAllocationNoteFn),
    allocateFn: mitVoranmeldungFrage(useServerFn(allocateTransaction)),
    markPrivatFn: useServerFn(markBankTransactionPrivate),
    unmarkPrivatFn: useServerFn(unmarkBankTransactionPrivate),
    splitFn: mitVoranmeldungFrage(useServerFn(splitTransaction)),
    restFn: mitVoranmeldungFrage(useServerFn(allocateTransactionWithRest)),
    paymentFeeFn: mitVoranmeldungFrage(useServerFn(allocatePaymentAndFee)),
    feesFn: useServerFn(allocateProviderFees),
    reverseFn: useServerFn(reverseTransactionAllocation),
    transferFn: useServerFn(transferBetweenAccounts),
    dauerbelegFn: mitVoranmeldungFrage(useServerFn(bookAndAllocateDauerbelegFn)),
    neutralizeFn: useServerFn(neutralizeBankTransactions),
    reverseNeutralizationFn: useServerFn(reverseBankNeutralization),
    decideDuplicateFn: useServerFn(decideBankDuplicate),
    markiereDubletteFn: useServerFn(markiereBankDublette),
    sucheDublettenOriginaleFn: useServerFn(sucheDublettenOriginale),
    batchFn: mitVoranmeldungFrage(useServerFn(allocateDirectDebitBatchFn)),
    returnFn: mitVoranmeldungFrage(useServerFn(allocateDirectDebitReturnFn)),
  };
}
