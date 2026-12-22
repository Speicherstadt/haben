import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AMAZON_MARKETPLACES } from "@haben/core";
import { type FormEvent, useState } from "react";
import { NoticeBanner } from "../../components/NoticeBanner.tsx";
import { PURPOSE_SHORT } from "../../lib/kontozweck.ts";
import { useAction } from "../../lib/use-action.ts";
import { useSubmitCheck } from "../../lib/use-submit-check.ts";
import { updateBankAccount } from "../../server/functions/bank.ts";
import { FormDialog } from "../../components/FormDialog.tsx";
import { Field } from "../../components/Field.tsx";
import { AnfangsbestandFelder, useAnfangsbestand } from "./-bank-anfangsbestand.tsx";
import { KartenFelder, kartenziffernProblem, SachkontoFeld, type SachkontoDaten } from "./-bank-sachkonto.tsx";
import type { Data } from "./-bank-daten.ts";
import { BankKostenstellenWahl, type BankKostenwahl } from "./-bank-kostenstellen.tsx";

/**
 * Name und Zweck eines Kontos im Dialog (#1951), etwa „Geschäftskonto“ und „Steuerkonto“ bei derselben Bank, dazu das
 * Sachkonto bis zur ersten Buchung (#1853) und der Anfangsbestand, wo kein Auszug den Kontostand nennt (#2503, #2735)
 */
export function NameUndZweckDialog({
  account,
  purposes,
  ledger,
  sachkonten,
  onClose,
}: {
  account: Data["accounts"][number];
  purposes: Data["purposes"];
  ledger: string | undefined;
  sachkonten: SachkontoDaten & Pick<Data, "kostenstellen">;
  onClose: () => void;
}) {
  const router = useRouter();
  const updateFn = useServerFn(updateBankAccount);
  const [name, setName] = useState(account.name);
  const [purpose, setPurpose] = useState(account.purpose);
  const [marketplace, setMarketplace] = useState(account.marketplace ?? "");
  const [bankLedgerIndex, setBankLedgerIndex] = useState(account.bankLedgerIndex);
  const [kostenwahl, setKostenwahl] = useState<BankKostenwahl>({});
  const [autoAllocationEnabled, setAutoAllocationEnabled] = useState(account.autoAllocationEnabled);
  const [abrechnung, setAbrechnung] = useState(account.cardClearingAccount);
  const [ziffern, setZiffern] = useState(account.cardLast4 ?? "");
  const dienstleister = account.purpose === "zahlungsdienstleister";
  const karte = purpose === "kreditkarte";
  // Ohne IBAN wird aus der Karte kein Bankkonto (#2615)
  const zweckFest = account.purpose === "kreditkarte" && !account.iban;
  const anfangsbestand = useAnfangsbestand(account);
  // Ein Privatkonto zeigt keinen Stand; der Server lehnt ihn dort ab
  const mitAnfangsbestand = account.anfangsbestandMoeglich && purpose !== "privat";
  // Privatkonto und Kreditkarte buchen keine Rechnungen, ein Zahlungsdienstleister hat eigene Regeln für Zahlung und Gebühr
  const mitAutomatik = !dienstleister && purpose !== "privat" && !karte;
  const { busy, notice, run } = useAction();
  const { form, error, check } = useSubmitCheck({
    name: name.trim() === "" ? "Trag einen Namen ein." : null,
    ziffern: karte ? kartenziffernProblem(ziffern) : null,
    ...(mitAnfangsbestand ? anfangsbestand.fehler : { anfangsbestand: null, stichtag: null }),
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    void run(async () => {
      await updateFn({
        data: {
          id: account.id,
          name,
          purpose: purpose === "zahlungsdienstleister" ? undefined : purpose,
          marketplace: account.provider === "amazon" ? marketplace : undefined,
          // Nach der ersten Buchung fest; ein privates Konto hat keins (der Server setzt es dann zurück), eine Karte auch nicht
          bankLedgerIndex: account.geldkontoFest || purpose === "privat" || karte ? undefined : bankLedgerIndex,
          cardClearingAccount: karte && !account.geldkontoFest ? abrechnung : undefined,
          cardLast4: karte ? ziffern.trim() : undefined,
          anfangsbestand: mitAnfangsbestand ? anfangsbestand.wert : undefined,
          defaultKost1Id: kostenwahl.kost1Id,
          defaultKost2Id: kostenwahl.kost2Id,
          // Nur am Bankkonto; der Server schaltet sie am Privatkonto aus
          autoAllocationEnabled: mitAutomatik ? autoAllocationEnabled : undefined,
        },
      });
      await router.invalidate();
      onClose();
    });
  }

  return (
    <FormDialog open title="Name und Zweck" onClose={onClose}>
      <form ref={form} onSubmit={onSubmit} aria-label="Name und Zweck des Kontos" noValidate>
        <p className="small muted" style={{ margin: 0 }}>
          {PURPOSE_SHORT[account.purpose]} ·{" "}
          {account.iban ? account.iban.replace(/(.{4})/g, "$1 ").trim() : `${account.ledgerIndex !== null ? "Verrechnungskonto" : "Sachkonto"} ${ledger ?? ""}`}
          {account.cardLast4 ? ` · Karte •••• ${account.cardLast4}` : ""}
        </p>
        <Field label="Name des Kontos" error={error("name")}>
          {(control) => <input {...control} value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />}
        </Field>
        {!dienstleister && !zweckFest && (
          <Field label="Zweck">
            {(control) => (
              <select {...control} value={purpose} onChange={(e) => setPurpose(e.target.value as typeof purpose)}>
                {purposes.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {karte && (
          <KartenFelder
            daten={sachkonten}
            kontoId={account.id}
            abrechnung={abrechnung}
            onAbrechnung={setAbrechnung}
            ziffern={ziffern}
            onZiffern={setZiffern}
            ziffernFehler={error("ziffern")}
            verrechnungskonto={account.ledgerIndex !== null && account.purpose === "kreditkarte" ? ledger : undefined}
            fest={account.geldkontoFest}
          />
        )}
        {purpose !== "privat" && !karte && (
          <SachkontoFeld
            daten={sachkonten}
            kontoId={account.id}
            wert={bankLedgerIndex}
            onChange={setBankLedgerIndex}
            dienstleister={dienstleister}
            verrechnungskonto={account.ledgerIndex !== null ? ledger : undefined}
            fest={account.geldkontoFest}
          />
        )}
        {account.provider === "amazon" && <MarktplatzFeld wert={marketplace} onChange={setMarketplace} fest={account.hasTransactions} />}
        <BankKostenstellenWahl
          kostenstellen={sachkonten.kostenstellen}
          wert={kostenwahl}
          vorgabe={{ kost1Id: account.defaultKost1Id, kost2Id: account.defaultKost2Id }}
          label=" für Direktbuchungen"
          onChange={setKostenwahl}
        />
        {mitAnfangsbestand && <AnfangsbestandFelder a={anfangsbestand} dienstleister={dienstleister} karte={karte} error={error} />}
        {mitAutomatik && <AutomatikFeld checked={autoAllocationEnabled} onChange={setAutoAllocationEnabled} />}
        {!dienstleister && (
          <span className="small muted">
            Der Name ist nur Anzeige; Umsätze und Import über die IBAN bleiben, wie sie sind. Der Zweck steuert Vorschläge im Bankabgleich (Geldtransit zwischen
            eigenen Konten, Umsatzsteuer auf dem Steuerkonto, Privat beim Privatkonto), die IBAN für „Bankverbindung ändern“ beim Finanzamt und die Deckung der
            Zahllast in der Übersicht.
          </span>
        )}
        <NoticeBanner notice={notice} />
        <div className="actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Speichern
          </button>
        </div>
      </form>
    </FormDialog>
  );
}

/** Marktplatz eines Amazon-Kontos, änderbar bis zum ersten Import */
function MarktplatzFeld({ wert, onChange, fest }: { wert: string; onChange: (wert: string) => void; fest: boolean }) {
  return (
    <>
      <Field label="Marktplatz">
        {(control) => (
          <select {...control} value={wert} onChange={(e) => onChange(e.target.value)} disabled={fest} aria-describedby="marktplatz-hinweis">
            {AMAZON_MARKETPLACES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        )}
      </Field>
      <span className="small muted" id="marktplatz-hinweis">
        {fest
          ? "Der Marktplatz lässt sich nach dem ersten Import nicht mehr ändern, damit kein Report in das falsche Konto läuft."
          : "Jede Amazon-Abrechnung gehört zu ihrem Marktplatz; ein Report für einen anderen Marktplatz wird abgelehnt."}
      </span>
    </>
  );
}

/** Haken der Zuordnung ohne Klick (auto-zuordnung.ts) mit dem Hinweis, wann sie bucht */
function AutomatikFeld({ checked, onChange }: { checked: boolean; onChange: (ein: boolean) => void }) {
  return (
    <div className="checkbox-hinted">
      <label className="checkbox">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby="auto-zuordnung-hinweis" />
        <span>Eindeutige Zahlungseingänge automatisch zuordnen</span>
      </label>
      <span id="auto-zuordnung-hinweis" className="field-hint">
        Haben bucht einen Eingang in Euro ohne Klick auf seine Rechnung, wenn der Betrag genau dem offenen Betrag entspricht, der Verwendungszweck die
        vollständige Rechnungsnummer oder den Verwendungszweck der Rechnung nennt, keine andere Rechnung in Frage kommt und sein Zeitraum noch nicht gemeldet
        ist. Alles andere bleibt ein Vorschlag, ebenso Umsätze aus einer externen Quelle der REST-API und alles nach dem Stilllegen des Kontos. Die IBAN des
        Zahlers hinterlegt Haben dabei nicht am Kontakt. Jede Zuordnung steht im Änderungsprotokoll und lässt sich aufheben.
      </span>
    </div>
  );
}
