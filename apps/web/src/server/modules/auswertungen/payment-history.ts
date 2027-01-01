import { formatEuro, legacySettlement } from "@haben/core";
import { lexDate, type SevInvoice } from "@haben/import";
import { sql, type SQL } from "drizzle-orm";
import { type LegacyPayment, type LegacySource, legacyPaymentStates } from "../../db/schema.ts";
import { expenseCreditNote } from "./sevdesk-richtung.ts";

type PaymentSource = {
  source: LegacySource;
  gross: number;
  status: string;
  payment: LegacyPayment | null;
  /** `effectivePayDate`; fehlt es, gilt die Unklarheit unbegrenzt. */
  payDate?: string | null;
};

/**
 * Jüngster Zahlungsstand, den ein späterer Abruf aus sevDesk oder Lexware Office zum Beleg `voucherId` nachgetragen hat (#2645, #4516); keiner, solange die
 * Archivkopie gilt. Abrufe laufen nacheinander und eine ältere Sicherung trägt nichts nach: Der zuletzt angelegte gilt.
 */
const fromLatestState = (voucherId: string) =>
  `from legacy_payment_states state where state.voucher_id = ${voucherId} order by state.created_at desc, state.id desc limit 1`;
const latestState = (voucherId: string, column: "status" | "payment_ids" | "raw" | "as_of") => `(select state.${column} ${fromLatestState(voucherId)})`;

/**
 * Nur die gültige Fassung eines Belegs: Ein späterer Lauf hat eine ungeprüfte Fassung aus Lexware Office durch die gebuchte
 * abgelöst (#4516). Die abgelöste bleibt im Archiv und zählt nirgends mit.
 */
export const gueltigeFassung = (alias: string) =>
  sql<boolean>`not exists (select 1 from lexoffice_vouchers neuer where neuer.replaces_id = ${sql.raw(alias)}.id)`;

/** Status in der Quelle nach dem jüngsten Stand */
export const effectiveStatus = (alias: string) => sql<string>`coalesce(${sql.raw(latestState(`${alias}.id`, "status"))}, ${sql.raw(alias)}.status)`;

/** Antwort der Quelle zum jüngsten Stand */
const effectiveRaw = (alias: string) => `coalesce(${latestState(`${alias}.id`, "raw")}, ${alias}.raw)`;

/** Was sevDesk nach dem jüngsten Stand zur Zahlung nennt, zum Vergleich mit einer neuen Belegliste (`sameSevPaymentState`) */
export const effectivePaymentFields = (alias: string) =>
  sql<
    Pick<SevInvoice, "status" | "paidAmount" | "payDate" | "sumGross">
  >`(select jsonb_build_object('status', stand.raw->'status', 'paidAmount', stand.raw->'paidAmount', 'payDate', stand.raw->'payDate',
      'sumGross', stand.raw->'sumGross')
    from (select ${sql.raw(effectiveRaw(alias))} as raw) stand)`;

/** `payDate` nach dem jüngsten Stand, für `settledOn` und `unclearFrom` */
export const effectivePayDate = (alias: string) => sql<string | null>`${sql.raw(effectiveRaw(alias))}->>'payDate'`;

/** Stand der Belegliste, aus der ein späterer Abruf den Zahlungsstand nachgetragen hat; null: Stand der Archivkopie */
export const paymentStateAt = (alias: string) => sql<Date | null>`${sql.raw(latestState(`${alias}.id`, "as_of"))}`.mapWith(legacyPaymentStates.asOf);

/**
 * Stornierte sevDesk- und MOCO-Rechnungen und ihre Stornorechnungen, je ID das Datum des Stornos. sevDesk führt beide als „bezahlt“
 * ohne Zahlung; erkennbar ist das Paar nur an invoiceType SR und origin (#472). Nur der volle Betrag, nur ohne Zahlung und
 * nur bei genau einer Stornorechnung zur Rechnung: Sonst erklärt der Storno den Zahlungsstand nicht. Dazu zählen auch SR,
 * die selbst kein gültiges Paar bilden. Die Ursprünge werden vor dem Join gruppiert, damit kein Scan je Kandidat nötig ist (#2050).
 */
const unpaid = (alias: string) => `coalesce(${alias}.raw->>'paidAmount', '') ~ '^0*([.,]0*)?$' and coalesce(${alias}.raw->>'payDate', '') = ''`;
/**
 * Die Stornorechnung darf ein payDate tragen: sevDesk markiert sie beim Stornieren teils als bezahlt, ohne dass Geld floss
 * (#472, Entscheidung im Issue). Dann zählt nur ein ausdrücklich genanntes paidAmount von 0. Ebenso legt sevDesk beim Stornieren
 * teils einen Eintrag in CheckAccountTransactionLog mit amountPaid 0 an; eine Zuordnung über 0 € ist keine Zahlung.
 */
const stornoUnpaid = (alias: string) => `(${unpaid(alias)} or ${alias}.raw->>'paidAmount' ~ '^0+([.,]0*)?$')`;
/** Beide nach dem jüngsten Stand: Eine vor dem Storno aufgehobene Zahlung hindert das Paar nicht, solange kein payDate stehen blieb (#2645) */
const STORNO_PAIRS = sql.raw(`(select coalesce(jsonb_object_agg(member.id, member.date), '{}'::jsonb) from (
  select member.id, storno.date
  from lexoffice_vouchers storno
  join (
    select raw->'origin'->>'id' as origin_id
    from lexoffice_vouchers
    where source = 'sevdesk' and upper(raw->>'invoiceType') = 'SR'
    group by raw->'origin'->>'id'
    having count(*) = 1
  ) eindeutige on eindeutige.origin_id = storno.raw->'origin'->>'id'
  join lexoffice_vouchers original on original.lexoffice_id = 'invoice/' || (storno.raw->'origin'->>'id') and original.source = 'sevdesk'
  cross join lateral (select ${effectiveRaw("storno")} as raw) storno_stand
  cross join lateral (select ${effectiveRaw("original")} as raw) original_stand
  cross join lateral (values (storno.id::text), (original.id::text)) as member(id)
  where storno.type = 'creditnote' and storno.source = 'sevdesk' and upper(storno.raw->>'invoiceType') = 'SR'
    and storno.raw->'origin'->>'objectName' = 'Invoice' and storno.gross = -original.gross
    and ${stornoUnpaid("storno_stand")} and ${unpaid("original_stand")}
    and not exists (select 1 from legacy_voucher_payments paid where paid.voucher_id in (storno.id, original.id) and paid.amount <> 0
      and paid.external_id = any(coalesce(${latestState("paid.voucher_id", "payment_ids")}, array[paid.external_id])))
  union all
  -- MOCO: Storno (reversal) mit reversed_invoice_id; nur ohne Zahlung an beiden, sonst bleiben die Zahlungen als „storniert“ sichtbar
  select member.id, storno.date
  from lexoffice_vouchers storno
  join lexoffice_vouchers original on original.source = 'moco' and original.lexoffice_id = 'moco/invoice/' || (storno.raw->>'reversed_invoice_id')
  cross join lateral (values (storno.id::text), (original.id::text)) as member(id)
  where storno.source = 'moco' and storno.raw->>'reversal' = 'true' and storno.gross = -original.gross
    and jsonb_array_length(coalesce(storno.payment->'items', '[]')) = 0 and jsonb_array_length(coalesce(original.payment->'items', '[]')) = 0) as member(id, date))`);

/**
 * `create` einer Zahlungszeile (`p`) ist ein Zeitpunkt. Nur dann umwandeln: Ein unmögliches Datum bräche sonst jede Auswertung
 * ab, und die Zeile lässt sich nicht mehr ändern. Das Muster schließt Wörter aus, die PostgreSQL liest (`epoch`, `-infinity`).
 */
const CREATE_READABLE = sql.raw(`(p.raw->>'create' ~ '^\\d{4}-\\d{2}-\\d{2}' and pg_input_is_valid(p.raw->>'create', 'timestamptz'))`);

/** Herkunft der gezählten Zeilen `p` für `history`: Ist zu einer der Zeitpunkt nicht lesbar, sperrt „unreadable“ den Beleg */
const SEVDESK_HISTORY = sql`case when bool_or(coalesce(p.raw->>'create', '') <> '' and not ${CREATE_READABLE}) then 'unreadable' else 'sevdesk' end`;

/** Zahlungszeile `p`, die sevDesk bis zum Abruf der Archivkopie `alias` angelegt hatte; ohne `create` jede */
const beforeArchiving = (alias: string) => sql`case when ${CREATE_READABLE} then (p.raw->>'create')::timestamptz <= ${sql.raw(alias)}.created_at else true end`;

/** Kennungen der Zahlungszeilen, mit denen `effectivePayment` rechnet: laut Nachtrag, sonst die bis zum Abruf der Archivkopie */
export const effectivePaymentIds = (alias: string) => sql<string[]>`coalesce(${sql.raw(latestState(`${alias}.id`, "payment_ids"))},
    (select array_agg(p.external_id) from legacy_voucher_payments p where p.voucher_id = ${sql.raw(alias)}.id and ${beforeArchiving(alias)}), '{}')`;

/**
 * Zahlungsstand mit den belegten Einzelzahlungen aus legacy_voucher_payments statt der gespeicherten Verdichtung.
 * Die Archivkopie bleibt unverändert; ohne Einzelzahlungen gilt sie wie gespeichert. `alias` ist der Tabellenname
 * oder Alias von lexoffice_vouchers in der Abfrage.
 * Nur Zuordnungen, die sevDesk bis zum Abruf der Kopie angelegt hatte (`create` im CheckAccountTransactionLog): Die Kopie
 * zeigt den Stand von damals; eine spätere Zuordnung kann ihn nicht erklären, auch bei zufällig gleichem Betrag (Review #361).
 * Hat ein späterer Abruf einen neueren Stand nachgetragen (#2645), gilt dieser mit genau seinen Zuordnungen: Aufgehobene
 * Zuordnungen bleiben als Zeilen liegen, zählen aber nicht mehr.
 * Ist `create` nicht lesbar, bleibt offen, ob der Stand die Zahlung schon kannte: `history` „unreadable“ sperrt den Beleg.
 * Stornierte Rechnungen und ihr Storno sind ausgeglichen, ohne dass Geld floss.
 * Papierkram-Jahres-ZIPs (#3019): Zahlungszeilen aus späteren Jahren hängen nur in legacy_voucher_payments; Status und
 * offener Betrag werden daraus neu berechnet (Vorzeichen der Summe wie in paymentsFromRows).
 */
export function effectivePayment(alias: string): SQL<LegacyPayment | null> {
  const v = sql.raw(alias);
  // sevDesk (#3629): Korrekturen und Zahlungen aus dem Statusverlauf erkennt Haben an der Originalantwort
  const itemType = sql`case when ${v}.source in ('import', 'papierkram-export') then 'payment'
      when p.raw->>'objectName' = 'AccountingCorrection' then case p.raw->>'correctionType'
        when 'CB' then 'cashDiscount' when 'O' then 'paymentDifference' when 'OF' then 'dunningFee' when 'CF' then 'exchangeRateDifference'
        else 'unknown' end
      when p.raw->>'objectName' in ('InvoiceLog', 'VoucherLog', 'CreditNoteLog') then 'manualPayment'
      else 'partPaymentFinancialTransaction' end`;
  const paymentItems = sql`jsonb_agg(jsonb_build_object(
      'type', ${itemType}, 'date', p.date::text, 'amount', p.amount, 'account', p.account_name)
      order by p.date, p.external_id)`;
  const payment = sql`coalesce((
    select ${v}.payment || jsonb_build_object('status', 'cancelled', 'openAmount', 0, 'paidDate', null, 'items', '[]'::jsonb, 'history', 'storno', 'cancelledOn', pair.cancelled_on)
    from (select ${STORNO_PAIRS}->>(${v}.id::text) as cancelled_on) pair where pair.cancelled_on is not null and ${v}.payment is not null), (
    -- Lexware Office nennt die Einzelzahlungen ohne Kennung; sie stehen im Nachtrag selbst (#4516)
    select case when ${v}.source = 'lexoffice' then state.payment else state.payment || (select jsonb_build_object('history', ${SEVDESK_HISTORY}, 'items', coalesce(${paymentItems}, '[]'::jsonb))
      from legacy_voucher_payments p where p.voucher_id = ${v}.id and p.external_id = any(state.payment_ids)) end
    ${sql.raw(fromLatestState(`${alias}.id`))}), (
    select case
      when ${v}.source = 'papierkram-export' then
        ${v}.payment || jsonb_build_object(
          'items', ${paymentItems},
          -- voided/#3020 cancelled: nicht aus Zeilensumme wieder auf open setzen
          'status', case
            when ${v}.status = 'voided' or coalesce(${v}.payment->>'status', '') = 'cancelled' then 'cancelled'
            when greatest(0, abs(${v}.gross) - abs(coalesce(sum(p.amount), 0))) = 0 then 'balanced'
            when abs(coalesce(sum(p.amount), 0)) > 0 then 'partlyPaid'
            else 'open'
          end,
          'openAmount', case
            when ${v}.status = 'voided' or coalesce(${v}.payment->>'status', '') = 'cancelled' then 0
            else greatest(0, abs(${v}.gross) - abs(coalesce(sum(p.amount), 0)))
          end,
          'paidDate', case
            when ${v}.status = 'voided' or coalesce(${v}.payment->>'status', '') = 'cancelled' then null
            when greatest(0, abs(${v}.gross) - abs(coalesce(sum(p.amount), 0))) = 0
            then (array_agg(p.date::text order by p.date desc, p.external_id desc))[1]
            else null
          end
        )
      else
        jsonb_set(${v}.payment, '{items}', ${paymentItems})
          || jsonb_build_object('history', case when ${v}.source = 'import' then 'import' else ${SEVDESK_HISTORY} end)
    end
    from legacy_voucher_payments p where p.voucher_id = ${v}.id and ${v}.payment is not null
      and ${beforeArchiving(alias)}
    having count(*) > 0), ${v}.payment)`;
  // Ausgabe-Gutschriften (Honorar, Provision) stehen zur Laufzeit mit positivem Brutto; der gespeicherte offene Betrag
  // trägt noch das Vorzeichen der negativen Einnahme
  return sql<LegacyPayment | null>`(select case when ${sql.raw(expenseCreditNote(alias))} and eff.p->>'openAmount' is not null
      then jsonb_set(eff.p, '{openAmount}', to_jsonb(-(eff.p->>'openAmount')::numeric)) else eff.p end
    from (select ${payment} as p) eff)`;
}

/**
 * Belegte Einzelzahlungen erklären den Zahlungsstand nur, wenn sie in eine Richtung gehen und mit den Korrekturen genau
 * aufgehen. Eine Zuordnung über 0 € hat keine Richtung (#472).
 */
function historyIssue(gross: number, payment: LegacyPayment): string | null {
  const { mixed, settled: sum } = legacySettlement(payment.items);
  if (mixed)
    return "sevDesk-Zahlungshistorie unvollständig: Die Einzelzahlungen enthalten Zahlung und Rückbuchung; Monatswerte und Stand am Stichtag müssen geklärt werden";
  const paid = Math.abs(gross) - Math.abs(payment.openAmount);
  return sum === paid
    ? null
    : `sevDesk-Zahlungshistorie unvollständig: Belegte Einzelzahlungen ergeben ${formatEuro(sum)} von ${formatEuro(paid)} Zahlungsstand; Monatswerte und Stand am Stichtag müssen geklärt werden`;
}

/** Teilzahlung, deren Betrag sevDesk nicht nennt oder die sich auf einen inzwischen geänderten Beleg bezieht (`mapSevPaymentState`) */
const PARTIAL_AMOUNT_ISSUE =
  "sevDesk-Zahlungshistorie unvollständig: Der Beleg ist teilweise bezahlt, der offene Rest aber nicht bestimmbar; Monatswerte und Stand am Stichtag müssen geklärt werden";

/** Ein storniertes Original ist weder offen noch bezahlt; es bleibt im Archiv, wird aber kein offener Posten. */
const VOIDED_ISSUE = "Original storniert; keine offene Forderung oder Verbindlichkeit, nicht als offener Posten übernehmen.";

/** Ohne belegte Einzelzahlungen enthalten auch Altimporte nur den Gesamtbetrag am letzten Zahldatum. */
export function paymentHistoryIssue(voucher: PaymentSource): string | null {
  if (voucher.source === "papierkram") {
    if (voucher.status === "voided") return "Papierkram meldet Storno, aber kein Stornodatum. Der Stand am Stichtag ist ungeklärt.";
    return "Papierkram liefert keine Einzelzahlungen. Der offene Betrag am Stichtag und die Zahlungstage müssen geprüft werden.";
  }
  if (voucher.source === "import") {
    const payment = voucher.payment;
    if (voucher.status === "voided") return VOIDED_ISSUE;
    if (voucher.status === "unknown") return "Übernommener Zahlungsstand ungeklärt; Stand am Stichtag und Zahlungszeitpunkte müssen geprüft werden.";
    if (payment?.history === "import") return historyIssue(voucher.gross, payment)?.replaceAll("sevDesk", "Import") ?? null;
    return (payment && Math.abs(payment.openAmount) !== Math.abs(voucher.gross)) || voucher.status === "paid" || voucher.status === "partlyPaid"
      ? "Übernommene Zahlungsdaten ungeklärt: Der Bezahlt-Status ist kein Nachweis von Betrag und Zahlungszeitpunkt."
      : null;
  }
  // Papierkram nennt zum stornierten oder gelöschten Beleg Zahlung und Stornozeile; ihre Lage zum Stichtag sagt nichts über
  // einen offenen Betrag (#3020). Der gespeicherte Status entscheidet, auch für Belege, die 0.18.0 als offen importiert hat.
  if (voucher.source === "papierkram-export") return voucher.status === "voided" ? VOIDED_ISSUE : null;
  if (voucher.source !== "sevdesk") return null;
  const payment = voucher.payment;
  if (payment?.history === "storno") return null;
  if (payment?.status === "partlyPaid" && Math.abs(payment.openAmount) === Math.abs(voucher.gross)) return PARTIAL_AMOUNT_ISSUE;
  if (payment?.history === "unreadable")
    return "sevDesk-Zahlungshistorie unvollständig: Zu mindestens einer Einzelzahlung fehlt ein lesbarer Zeitpunkt der Zuordnung; Monatswerte und Stand am Stichtag müssen geklärt werden";
  if (payment?.history === "sevdesk") return historyIssue(voucher.gross, payment);
  const paid = payment && (Math.abs(payment.openAmount) !== Math.abs(voucher.gross) || payment.items.length > 0);
  return paid || voucher.status === "paid" || voucher.status === "partlyPaid"
    ? "sevDesk-Zahlungshistorie unvollständig: Einzelzahlungen sind nicht belegt; Monatswerte und Stand am Stichtag müssen geklärt werden"
    : null;
}

/**
 * Tag des vollständigen Ausgleichs eines sevDesk-Belegs. Laut sevDesk-OpenAPI ist `payDate` „the date the end-customer
 * has paid the invoice“ (https://api.sevdesk.de/openapi.yaml); nach dem Ausgleich liegt keine Zahlung mehr. Aus den
 * Originaldaten, nicht aus `payment.paidDate`: Altimporte setzten dort ohne payDate ersatzweise das Belegdatum.
 */
export function settledOn(voucher: PaymentSource): string | null {
  if (voucher.source === "papierkram") return voucher.payment?.status === "balanced" ? voucher.payment.paidDate : null;
  if (voucher.source === "import")
    return voucher.payment?.status === "balanced" && !paymentHistoryIssue(voucher)
      ? (voucher.payment.items
          .map((p) => p.date)
          .sort()
          .at(-1) ?? null)
      : null;
  if (voucher.source !== "sevdesk" || voucher.payment?.status !== "balanced") return null;
  return lexDate(voucher.payDate);
}

/**
 * Kann ein Beleg mit unklarer Zahlungshistorie eine Zahlung ab `from` (JJJJ, JJJJ-MM oder JJJJ-MM-TT) haben?
 * Ein ausgeglichener Beleg nur bis zu seinem Ausgleich; ohne Ausgleichsdatum immer.
 */
export function unclearFrom(voucher: PaymentSource, from: string): boolean {
  if (!paymentHistoryIssue(voucher)) return false;
  const settled = settledOn(voucher);
  return settled === null || settled.slice(0, from.length) >= from;
}

/**
 * Keine Verdichtung aus einem Altimport als echte Zahlung ausgeben; gespeicherte Originaldaten bleiben unberührt.
 * Die Zeilen eines stornierten Papierkram-Belegs sind keine Verdichtung, sondern Zahlung und Stornozeile des Exports: Sie
 * bleiben sichtbar (#3020).
 */
export function visiblePayment(voucher: PaymentSource): LegacyPayment | null {
  if (voucher.source === "papierkram-export") return voucher.payment;
  return voucher.payment && paymentHistoryIssue(voucher) ? { ...voucher.payment, paidDate: settledOn(voucher), items: [] } : voucher.payment;
}
