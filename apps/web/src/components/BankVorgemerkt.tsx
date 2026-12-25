import { formatDate } from "../lib/format.ts";
import { zeitText } from "../lib/kontenkarten.ts";
import type { VorgemerkterUmsatz } from "../server/modules/bank/index.ts";
import { UmsatzBetrag } from "./BankGebuehr.tsx";
import { Status } from "./Status.tsx";

/**
 * Vorgemerkte Umsätze über den gebuchten (#1394), nur zum Lesen: Die Bank kann sie noch ändern oder verwerfen, deshalb weder
 * Link noch Kästchen noch „Bestätigen“. `kontoName` nur in „Alle Konten“.
 */
export function VorgemerkteUmsaetze({ umsaetze, kontoName }: { umsaetze: VorgemerkterUmsatz[]; kontoName: ReadonlyMap<string, string> | null }) {
  return umsaetze.map((u) => (
    <div key={u.id} className="tx-wrap">
      <div className="table-row tx-cols tx-row tx-vorgemerkt">
        <span>{u.bookingDate ? formatDate(u.bookingDate) : "–"}</span>
        <span className="tx-name">{u.counterpartyName || "–"}</span>
        <span className="tx-zweck">
          {/* Am Handy fällt die Spalte Datum weg, und ein Panel, in dem es sonst steht, gibt es hier nicht */}
          {u.bookingDate && <span className="tx-tag">{formatDate(u.bookingDate)} · </span>}
          {[kontoName?.get(u.bankAccountId), u.purpose].filter(Boolean).join(" · ")}
        </span>
        <UmsatzBetrag betrag={u.amount} gebuehr={null} vorgemerkt />
        <span>
          <Status detail={`Stand ${zeitText(u.stand, new Date())}`}>Vorgemerkt</Status>
        </span>
      </div>
    </div>
  ));
}
