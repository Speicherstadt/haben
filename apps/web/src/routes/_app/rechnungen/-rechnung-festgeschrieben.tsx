import { belegartWorte, formatEuro, positionNumbers } from "@haben/core";
import { useNavigate, useRouter, getRouteApi } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { MailVerlauf } from "../../../components/MailVerlauf.tsx";
import { RechnungVerrechnung } from "../../../components/RechnungVerrechnung.tsx";
import { SendMailForm } from "../../../components/SendMail.tsx";
import { zeigtZahlungskarte } from "../../../lib/invoice.ts";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { useAction } from "../../../lib/use-action.ts";
import { useBereichAktiv } from "../../../lib/use-bereich.ts";
import type { CorrectionSelection } from "../../../server/modules/rechnungen/index.ts";
import { cancelFinalInvoice, correctFinalInvoice } from "../../../server/functions/invoices.ts";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { KorrekturAktionen } from "../../../components/KorrekturAktionen.tsx";
import { PdfVorschau } from "../../../components/PdfVorschau.tsx";
import { Ausbuchungen, Payments, useAusbuchen } from "./-rechnung-zahlungen.tsx";
import { beimKunden, type Detail, naechsterSchritt, titleOf, versendet } from "./-rechnung-daten.ts";
import { Korrekturen } from "./-rechnung-korrekturen.tsx";
import { RechnungKopf } from "./-rechnung-kopf.tsx";
import { RechnungAngaben } from "./-rechnung-angaben.tsx";
import { RechnungWeiteres } from "./-rechnung-weiteres.tsx";
import { Mahnverlauf } from "./-rechnung-mahnungen.tsx";
import { Ratenzahlung } from "./-rechnung-raten.tsx";

const route = getRouteApi("/_app/rechnungen/$id");

type Versandart = "rechnung" | "mahnung" | "ratenzahlung";

export function FinalInvoice({ data }: { data: Detail }) {
  const { invoice, correctedBy } = data;
  // Die Steuerberatung sieht die Rechnung, ändert und versendet aber nichts
  const inhaber = route.useRouteContext().user.role === "inhaber";
  const mahnwesen = useBereichAktiv("mahnwesen");
  // Ohne Kasse im Menü auch kein Weg zur Barzahlung; gebuchte Barzahlungen bleiben in der Liste
  const kasse = useBereichAktiv("/kasse");
  const router = useRouter();
  const { busy, notice, run } = useAction();
  const ausbuchen = useAusbuchen();
  /** Was gerade per E-Mail versendet wird: die Rechnung, eine Mahnung oder die Vereinbarung über Raten */
  const [mailing, setMailing] = useState<{ kind: Versandart; id: string } | null>(null);
  const [mailNotice, setMailNotice] = useState<string | null>(null);
  const startMail = (kind: Versandart, id: string) => {
    setMailNotice(null);
    setMailing({ kind, id });
  };
  const mailDone = (message: string) => {
    setMailing(null);
    setMailNotice(message);
    void router.invalidate();
  };
  const cancelled = correctedBy.find((c) => c.kind === "storno" && c.status === "final");
  const canAmend = inhaber && invoice.kind === "rechnung" && !cancelled;
  // Die Steuerberatung hat keinen nächsten Schritt: Sie sendet und mahnt nicht
  const schritt = inhaber
    ? naechsterSchritt({ listStatus: data.listStatus, beimKunden: beimKunden(data), mahnwesen: mahnwesen && !invoice.factoring && !data.dunningHold })
    : null;

  return (
    <>
      <RechnungKopf data={data} inhaber={inhaber} action={{ busy, run }} cancelled={cancelled} />
      <NoticeBanner notice={notice} />

      <div className="grid-main">
        <PdfVorschau src={`/api/rechnung/${invoice.id}/pdf`} title={`PDF der ${belegartWorte(invoice.documentType).wort} ${invoice.number}`} />
        <div className="stack">
          <RechnungAngaben data={data} cancelled={cancelled} />

          <MailKarte
            data={data}
            inhaber={inhaber}
            primaer={schritt === "senden"}
            formOffen={mailing?.kind === "rechnung"}
            notice={mailNotice}
            onSend={() => startMail("rechnung", invoice.id)}
            onDone={mailDone}
          />

          <Ratenzahlung
            data={data}
            inhaber={inhaber}
            mailingId={mailing?.kind === "ratenzahlung" ? mailing.id : undefined}
            onMail={(id) => startMail("ratenzahlung", id)}
            onMailDone={mailDone}
          />

          <Mahnverlauf
            data={data}
            inhaber={inhaber}
            mahnwesen={mahnwesen}
            primaer={schritt === "mahnen"}
            mailingId={mailing?.kind === "mahnung" ? mailing.id : undefined}
            onMail={(id) => startMail("mahnung", id)}
            onMailDone={mailDone}
          />

          {inhaber && zeigtZahlungskarte(invoice.kind, data.payments.length, data.open) && (
            <Payments
              invoiceId={invoice.id}
              payments={data.payments}
              open={data.open}
              cashable={kasse && invoice.kind !== "storno" && invoice.currency === "EUR"}
              zahlungVonHand={data.zahlungVonHand}
              ratenMoeglich={data.ratenMoeglich}
            />
          )}

          {inhaber && invoice.kind !== "storno" && <Ausbuchungen ausbuchbar={data.ausbuchbar} writeOffs={data.writeOffs} aktionen={ausbuchen} />}

          {invoice.status === "final" && invoice.kind !== "storno" && (
            <RechnungVerrechnung invoiceId={invoice.id} art={invoice.documentType ?? data.corrects?.documentType} readOnly={!inhaber} />
          )}

          <RechnungWeiteres data={data} inhaber={inhaber} ausbuchen={ausbuchen} />

          {correctedBy.length > 0 && <Korrekturen correctedBy={correctedBy} />}

          {canAmend && <Korrigieren data={data} action={{ busy, run }} />}
        </div>
      </div>
    </>
  );
}

/** Versand der Rechnung per E-Mail und das Protokoll dazu; „Rechnung senden“ ist die Hauptaktion, solange das der nächste Schritt ist */
function MailKarte({
  data,
  inhaber,
  primaer,
  formOffen,
  notice,
  onSend,
  onDone,
}: {
  data: Detail;
  inhaber: boolean;
  primaer: boolean;
  formOffen: boolean;
  notice: string | null;
  onSend: () => void;
  onDone: (message: string) => void;
}) {
  const { invoice } = data;
  return (
    <section className="card" aria-labelledby="mail-heading">
      <h2 id="mail-heading">Per E-Mail</h2>
      <MailVerlauf mails={data.mails} titel={(m) => (m.kind === "rechnung" ? titleOf(invoice) : m.kind === "mahnung" ? "Mahnung" : "Ratenzahlung")} />
      {notice && (
        <div className="banner banner-ok" role="status">
          {notice}
        </div>
      )}
      {!inhaber ? null : formOffen ? (
        // Redact zählt die Zeilen des Protokolls darüber mit: ohne key entstünde das Formular nach einem Fehlversuch neu, das Getippte wäre weg
        <SendMailForm key="mail" kind="rechnung" art={invoice.documentType} id={invoice.id} onDone={onDone} />
      ) : (
        <div className="actions">
          <button type="button" className={primaer ? "btn btn-primary" : "btn"} onClick={onSend}>
            {versendet(data.mails) ? "Erneut senden" : `${titleOf(invoice)} senden`}
          </button>
        </div>
      )}
    </section>
  );
}

/** Storno oder Rechnungskorrektur; das Storno erst nach der Rückfrage mit Nummer, Kunde und Betrag. Danach geht es zum neuen Beleg */
function Korrigieren({ data, action }: { data: Detail; action: Pick<ReturnType<typeof useAction>, "busy" | "run"> }) {
  const { invoice, correctedBy } = data;
  const { wort, mehrzahl } = belegartWorte(invoice.documentType);
  const router = useRouter();
  const navigate = useNavigate();
  const cancel = useServerFn(cancelFinalInvoice);
  const correct = useServerFn(correctFinalInvoice);
  const [confirming, setConfirming] = useState(false);
  const onCancel = () => {
    void action.run(async () => {
      const storno = await cancel({ data: invoice.id });
      await router.invalidate();
      await navigate({ to: "/rechnungen/$id", params: { id: storno.id } });
    });
  };
  const onCorrect = (selection?: CorrectionSelection) =>
    action.run(async () => {
      const draft = await correct({ data: { id: invoice.id, selection } });
      await navigate({ to: "/rechnungen/$id", params: { id: draft.id } });
    });
  const buyer = invoice.buyer as { name: string } | null;
  const nummern = positionNumbers(data.lines, invoice.groupedNumbering);
  const hatKorrekturen = correctedBy.some((c) => c.kind === "korrektur" && c.status === "final");
  return (
    <section className="card" aria-labelledby="amend-heading">
      <h2 id="amend-heading">Korrigieren</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Festgeschriebene {mehrzahl} bleiben unverändert.
      </p>
      <ConfirmDialog
        open={confirming}
        title={`${wort} stornieren?`}
        facts={[
          { label: "Nummer", value: invoice.number ?? "–" },
          ...(buyer ? [{ label: "Kunde", value: buyer.name }] : []),
          { label: "Betrag", value: formatEuro(invoice.gross), strong: true },
        ]}
        confirmLabel="Stornieren"
        danger
        onConfirm={onCancel}
        onClose={() => setConfirming(false)}
      >
        <p>
          Es wird sofort eine Stornorechnung mit neuer Nummer erzeugt.
          {hatKorrekturen && " Jede festgeschriebene Korrektur bekommt ein eigenes Storno."}
        </p>
      </ConfirmDialog>
      <KorrekturAktionen
        art={invoice.documentType}
        busy={action.busy}
        positionen={data.lines.flatMap((line, i) => (line.deductionOf ? [] : [{ ...line, nummer: nummern[i]! }]))}
        waehrung={invoice.currency}
        preise={invoice.priceMode}
        rest={data.correctionRemainder}
        onCancel={() => setConfirming(true)}
        onCorrect={onCorrect}
      />
    </section>
  );
}
