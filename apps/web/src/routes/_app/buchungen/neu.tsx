import { tabTitel } from "../../../lib/tab-titel.ts";
import {
  formatEuro,
  freieBuchungPosting,
  type FreierSteuerschluessel,
  gewinnermittlungImJahr,
  isKapitalgesellschaft,
  MANUAL_MAX_LINES,
  manualFindingTexts,
  parseEuro,
  privatSeite,
  type ManualKind,
  type ManualLine,
} from "@haben/core";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useId, useState, type FormEvent } from "react";
import { DatevEroeffnung } from "../../../components/DatevEroeffnung.tsx";
import { SevdeskEroeffnung } from "../../../components/SevdeskEroeffnung.tsx";
import { NoticeBanner } from "../../../components/NoticeBanner.tsx";
import { useAction } from "../../../lib/use-action.ts";
import { useSubmitCheck } from "../../../lib/use-submit-check.ts";
import { createManualEntryFn, getManualEntryForm } from "../../../server/functions/journal.ts";
import styles from "../../../styles/auswertungen.css?url";
import erfassenStyles from "../../../styles/buchung-erfassen.css?url";
import { Field } from "../../../components/Field.tsx";
import { GbrPartnerSelect } from "../../../components/GbrPartnerSelect.tsx";
import { buchungsdatumFehler, buchungsjahr, eroeffnungstag, journalMonat } from "./-buchungsdatum.ts";
import { ArtDerBuchung, Buchungshinweise } from "./-buchungs-hinweise.tsx";
import { gewaehlteKennungen, kostenstellenZurWahl } from "./-buchungs-kostenstellen.tsx";
import { BuchungsZeile, SCHLUESSEL_NAME, sevdeskEroeffnungZeilen, useZeilen, type Zeilen } from "./-buchungs-zeile.tsx";
import { buchungsFehler, buchungsMeldungen, zellenSchluessel } from "./-buchungs-pruefung.ts";
import { DatumFeld } from "../../../components/DatumFeld.tsx";
import { AddButton } from "../../../components/AddButton.tsx";

export const Route = createFileRoute("/_app/buchungen/neu")({
  loader: () => getManualEntryForm(),
  head: () => ({ meta: [{ title: tabTitel("Buchung erfassen") }], links: [styles, erfassenStyles].map((href) => ({ rel: "stylesheet", href })) }),
  component: ManualEntryPage,
});

/** Betrag aus dem Feld; leer = 0, unlesbar = NaN (am Feld meldet das buchungsFehler, der Server „Betrag ungültig“) */
const amountOf = (text: string) => (text.trim() === "" ? 0 : (parseEuro(text) ?? Number.NaN));

function ManualEntryPage() {
  const data = Route.useLoaderData();
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">
            <Link to="/buchungen">Buchungen</Link> › Manuell
          </div>
          <h1>Buchung erfassen</h1>
        </div>
      </div>
      <ManualEntryForm data={data} />
    </>
  );
}

/** Die Zeilen, wie der Server sie annimmt: Kostenstellen mit ihrer id, er schreibt deren Kennung ins Journal */
const eingabeZeilen = (lines: readonly ManualLine[], rows: Zeilen["rows"]) =>
  lines.map(({ account, debit, credit, taxCode }, i) => ({
    account,
    debit,
    credit,
    taxCode: taxCode ?? null,
    kost1Id: rows[i]!.kost1Id || null,
    kost2Id: rows[i]!.kost2Id || null,
  }));

export type Data = Awaited<ReturnType<typeof getManualEntryForm>>;

/** Bankbestände aus sevDesk ins Formular; gibt die Konten zurück, die schon von Hand dastehen (dann ohne Übernahme) */
function takeOverBankBalances(eroeffnung: Data["sevdeskEroeffnung"], uebernehmen: Zeilen["uebernehmen"], danach: (datum: string) => void): string[] {
  if (!eroeffnung) return [];
  const doppelt = uebernehmen((firstKey) => sevdeskEroeffnungZeilen(eroeffnung.zeilen, firstKey));
  if (doppelt.length === 0) danach(eroeffnung.datum);
  return doppelt;
}

/** GbR (#2540): Eine Buchung auf ein Privatkonto gehört zu Einlagen oder Entnahmen eines Gesellschafters */
function useGesellschafter(data: Data, lines: readonly ManualLine[]) {
  const [partnerNumber, setPartnerNumber] = useState<number | undefined>(undefined);
  const noetig = data.gbrPartners !== null && lines.some((l) => privatSeite(data.kontenrahmen, l.account) !== null);
  return {
    partners: noetig ? data.gbrPartners : null,
    partnerNumber: noetig ? partnerNumber : undefined,
    setPartnerNumber,
    fehler: noetig && partnerNumber === undefined ? "Wähle den Gesellschafter der Einlage oder Entnahme." : null,
  };
}

/** Die Buchungszeilen mit Summe; `meldung` liefert den Fehler einer Zelle, `fehlerId` zeigt von der ersten Zeile auf die Liste */
function ZeilenTabelle({
  rows,
  data,
  mitSchluesseln,
  meldung,
  fehlerId,
  soll,
  haben,
  update,
  entfernen,
}: {
  rows: Zeilen["rows"];
  data: Data;
  mitSchluesseln: boolean;
  meldung: (key: string) => string | undefined;
  fehlerId: string | null;
  soll: number;
  haben: number;
  update: Zeilen["update"];
  entfernen: Zeilen["entfernen"];
}) {
  const kostenstellen = kostenstellenZurWahl(data.kostenstellen);
  // Am Handy steht jede Zeile als Karte (stack-table): In einer seitlich scrollenden Tabelle schnitte der Scrollbereich
  // die Trefferliste der Kontosuche ab. Relativ, damit die unsichtbaren Spaltennamen (visually-hidden, absolut) in der
  // Tabelle bleiben und die Seite nicht verbreitern
  return (
    <table className="report-table stack-table" style={{ position: "relative" }}>
      <caption className="visually-hidden">Buchungszeilen</caption>
      <thead>
        <tr>
          <th scope="col">Konto</th>
          <th scope="col">Bezeichnung</th>
          <th scope="col" className="num">
            Soll
          </th>
          <th scope="col" className="num">
            Haben
          </th>
          {mitSchluesseln && <th scope="col">Steuerschlüssel</th>}
          {kostenstellen && <th scope="col">Kostenstelle</th>}
          <th scope="col">
            <span className="visually-hidden">Entfernen</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, index) => (
          <BuchungsZeile
            key={r.key}
            r={r}
            index={index}
            accounts={data.accounts}
            kontenrahmen={data.kontenrahmen}
            mitSchluesseln={mitSchluesseln}
            kostenstellen={kostenstellen}
            spalten={5 + (mitSchluesseln ? 1 : 0) + (kostenstellen ? 1 : 0)}
            meldung={(field) => meldung(zellenSchluessel(r.key, field))}
            fehlerId={index === 0 ? fehlerId : null}
            entfernbar={rows.length > 2}
            update={update}
            entfernen={() => entfernen(r.key)}
          />
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" colSpan={2}>
            Summe{soll !== haben && ` · Differenz ${formatEuro(Math.abs(soll - haben))}`}
          </th>
          <td className="num" data-label="Soll">
            {formatEuro(soll)}
          </td>
          <td className="num" data-label="Haben">
            {formatEuro(haben)}
          </td>
          {mitSchluesseln && <td />}
          {kostenstellen && <td />}
          <td />
        </tr>
      </tfoot>
    </table>
  );
}

/** Was gebucht wird, wenn eine Zeile einen Steuerschlüssel trägt: brutto geteilt in Netto und Steuer */
function GebuchtWird({ zeilen, accounts }: { zeilen: ReturnType<typeof freieBuchungPosting>; accounts: Data["accounts"] }) {
  return (
    <div className="small" role="status" aria-label="Gebucht wird">
      <p className="muted" style={{ margin: 0 }}>
        Gebucht wird, brutto geteilt:
      </p>
      <ul style={{ margin: 0 }}>
        {zeilen.map((l, i) => (
          <li key={`${l.account}-${i}`}>
            <span className="mono">{l.account}</span> {accounts[l.account] ?? ""} · {l.debit > 0 ? "Soll" : "Haben"} {formatEuro(l.debit || l.credit)}
            {l.taxCode && ` · ${SCHLUESSEL_NAME[l.taxCode as FreierSteuerschluessel]}`}
            {l.kost1 && ` · KOST1 ${l.kost1}`}
            {l.kost2 && ` · KOST2 ${l.kost2}`}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Was noch fehlt. Die id steht an der Liste selbst: Ein aria-label daran ersetzte für aria-describedby ihren Text */
function NochNichtBuchbar({ id, texte, fehler }: { id: string; texte: string[]; fehler: boolean }) {
  return (
    <div role="status" aria-label="Noch nicht buchbar">
      <ul id={id} className={fehler ? "small field-error" : "small"} style={{ margin: 0 }}>
        {texte.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
    </div>
  );
}

function ManualEntryForm({ data }: { data: Data }) {
  const navigate = useNavigate();
  const create = useServerFn(createManualEntryFn);
  const { busy, notice, run } = useAction();
  const [kind, setKind] = useState<ManualKind>("umbuchung");
  const [date, setDate] = useState(data.today);
  const [description, setDescription] = useState("");
  const { rows, update, addRow, entfernen, uebernehmen } = useZeilen();

  const gmbh = isKapitalgesellschaft(data.rechtsform);
  const bilanz = gewinnermittlungImJahr(data, buchungsjahr(date, data.wirtschaftsjahrBeginn)) === "bilanz";
  // Steuerschlüssel gibt es für Umbuchungen, nicht als Kleinunternehmer (§ 19 Abs. 1 UStG)
  const mitSchluesseln = kind === "umbuchung" && !data.kleinunternehmer;
  const lines: ManualLine[] = rows.map((r) => ({
    account: r.account.trim(),
    debit: amountOf(r.debit),
    credit: amountOf(r.credit),
    taxCode: mitSchluesseln && r.taxCode ? r.taxCode : null,
    ...gewaehlteKennungen(r, data.kostenstellen),
  }));
  const mitSchluessel = lines.some((l) => l.taxCode);
  const gesellschafter = useGesellschafter(data, lines);
  const findings = buchungsMeldungen(rows, lines, data, kind, date);
  const { zellen, buchung } = buchungsFehler(rows, findings);
  const sum = (side: "debit" | "credit") => lines.reduce((s, l) => s + (Number.isFinite(l[side]) ? l[side] : 0), 0);
  const touched = rows.some((r) => r.account || r.accountText || r.debit || r.credit);
  const gebucht = mitSchluessel && findings.length === 0 ? freieBuchungPosting(lines, data.kontenrahmen) : null;
  // Was an einer Zeile fehlt, steht an deren Feld; was die ganze Buchung betrifft, als Liste unter der Tabelle. Auf die
  // Liste zeigt das Konto der ersten Zeile und bekommt den Fokus
  const buchungsFehlerId = useId();
  // Schlüssel der Zellen je Zeile (`<key>.<feld>`), daher string
  const { form, error, check } = useSubmitCheck<string>({
    date: buchungsdatumFehler(date, data.today, kind, data.wirtschaftsjahrBeginn),
    description: description.trim().length < 3 ? "Trag einen Buchungstext mit mindestens 3 Zeichen ein." : null,
    ...zellen,
    buchung: buchung.length > 0 ? buchung.join(" ") : null,
    partnerNumber: gesellschafter.fehler,
  });
  const buchungFehlt = Boolean(error("buchung"));
  // Vor dem ersten „Buchen“ sagt die Liste schon beim Tippen, was noch fehlt, auch an den Zeilen; danach stehen die Fehler
  // der Zeilen an ihren Feldern, und die Liste nennt nur noch, was die ganze Buchung betrifft
  const [versucht, setVersucht] = useState(false);
  const liste = versucht ? buchung : manualFindingTexts(findings);

  const uebernehmeSevdesk = () =>
    takeOverBankBalances(data.sevdeskEroeffnung, uebernehmen, (datum) => {
      setDate(datum);
      if (!description.trim()) setDescription("Eröffnung Bankbestände");
    });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    // Vor check, damit die Liste schon beim Fokus nur noch die ganze Buchung nennt; geht die Prüfung durch, zeigt useSubmitCheck
    // keine Fehler mehr an den Feldern, und die Liste nennt beim Tippen wieder alles (etwa nach einem Fehler des Servers)
    setVersucht(true);
    if (!check()) return;
    setVersucht(false);
    void run(async () => {
      await create({ data: { kind, date, description, lines: eingabeZeilen(lines, rows), partnerNumber: gesellschafter.partnerNumber } });
      await navigate({ to: "/buchungen", search: journalMonat(date) });
    });
  }

  return (
    <>
      <form ref={form} className="card stack" onSubmit={onSubmit} aria-label="Manuelle Buchung" noValidate>
        <Buchungshinweise kontenrahmen={data.kontenrahmen} gmbh={gmbh} bilanz={bilanz} mitSchluesseln={mitSchluesseln} />
        {bilanz && (
          <ArtDerBuchung
            kind={kind}
            onChange={(neu) => {
              setKind(neu);
              if (neu === "eroeffnung") setDate(eroeffnungstag(date, data.wirtschaftsjahrBeginn));
            }}
          />
        )}
        <div className="form-row cols-2">
          <Field label="Datum" error={error("date")}>
            {(control) => <DatumFeld {...control} value={date} max={data.today} onChange={(wert) => setDate(wert)} required />}
          </Field>
          <Field label="Buchungstext" error={error("description")}>
            {(control) => <input {...control} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} required minLength={3} />}
          </Field>
        </div>

        <ZeilenTabelle
          rows={rows}
          data={data}
          mitSchluesseln={mitSchluesseln}
          meldung={error}
          fehlerId={buchungFehlt ? buchungsFehlerId : null}
          soll={sum("debit")}
          haben={sum("credit")}
          update={update}
          entfernen={entfernen}
        />

        {/* Anfügen einer Zeile steht unter der Tabelle, nicht neben „Buchen“ (DESIGN.md, Knöpfe: AddButton); bei der
            Höchstzahl steht die Grenze an seiner Stelle (Gesperrte Knöpfe) */}
        {rows.length < MANUAL_MAX_LINES ? (
          <AddButton flush onClick={addRow}>
            Zeile hinzufügen
          </AddButton>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>
            Höchstens {MANUAL_MAX_LINES} Zeilen je Buchung.
          </p>
        )}
        {gesellschafter.partners && (
          <GbrPartnerSelect
            partners={gesellschafter.partners}
            value={gesellschafter.partnerNumber}
            onChange={gesellschafter.setPartnerNumber}
            error={error("partnerNumber")}
          />
        )}
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Buchen
          </button>
        </div>
        {gebucht && <GebuchtWird zeilen={gebucht} accounts={data.accounts} />}
        {(touched || buchungFehlt) && liste.length > 0 && <NochNichtBuchbar id={buchungsFehlerId} texte={liste} fehler={buchungFehlt} />}
        <NoticeBanner notice={notice} />
      </form>
      {kind === "eroeffnung" && data.datevEroeffnung && <DatevEroeffnung data={data.datevEroeffnung} />}
      {kind === "eroeffnung" && data.sevdeskEroeffnung && <SevdeskEroeffnung data={data.sevdeskEroeffnung} onUebernehmen={uebernehmeSevdesk} />}
    </>
  );
}
