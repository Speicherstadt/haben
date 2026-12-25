import { gruppierteIban } from "@haben/core";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { useAction } from "../lib/use-action.ts";
import { saveZahlerIbanFn } from "../server/functions/bank.ts";
import type { ZahlerIban } from "../server/modules/bank/index.ts";
import { BankverbindungSpeichernDialog } from "./BankverbindungSpeichernDialog.tsx";
import { Icon } from "./Icon.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

/** Zahlung eines Kunden von einer IBAN, die sein Kontakt nicht kennt (#915): Sie kommt nie still dazu, nur über „Im Kontakt speichern“ */
export function ZahlerIbanAngebot({ transactionId, zahler }: { transactionId: string; zahler: ZahlerIban | null }) {
  const router = useRouter();
  const save = useServerFn(saveZahlerIbanFn);
  const { notice, setNotice } = useAction();
  const [dialog, setDialog] = useState(false);
  return (
    <>
      <NoticeBanner notice={notice} />
      {zahler && (
        <div className="banner banner-info banner-aktion">
          <Icon name="info" />
          <span>
            „{zahler.contactName}“ zahlt von einer IBAN, die im Kontakt nicht steht:{" "}
            <span className="mono" translate="no">
              {gruppierteIban(zahler.iban)}
            </span>
          </span>
          <button type="button" className="btn btn-sm" onClick={() => setDialog(true)}>
            Im Kontakt speichern
          </button>
        </div>
      )}
      {zahler && dialog && (
        <BankverbindungSpeichernDialog
          iban={zahler.iban}
          kontoinhaber={zahler.kontoinhaber}
          kontaktName={zahler.contactName}
          bankverbindungen={zahler.bankverbindungen}
          onSave={async (bankverbindung) => {
            await save({ data: { transactionId, bankverbindung } });
            await router.invalidate({ sync: true });
            setNotice({ tone: "ok", text: `Die IBAN steht jetzt im Kontakt „${zahler.contactName}“.`, fokus: true });
          }}
          onClose={() => setDialog(false)}
        />
      )}
    </>
  );
}
