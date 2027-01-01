import { formatDecimal, formatEuro } from "@haben/core";
import { ConfirmDialog } from "../../../components/ConfirmDialog.tsx";
import { gleicheNummerText, kursMonatKurz } from "../../../lib/belegliste.ts";
import { formatDate } from "../../../lib/format.ts";
import type { useBelegAktionen } from "./-beleg-aktionen.tsx";
import { BewirtungVorBuchen } from "./-beleg-bewirtung-abschnitt.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";
import { GbrPartnerSelect } from "../../../components/GbrPartnerSelect.tsx";
import { UstIdVorBuchen } from "../../../components/UstIdVorFestschreiben.tsx";
import { umsatzText } from "./-beleg-umsatz.ts";

/** Alle Wege zum Buchen bestätigen denselben Stand, einschließlich noch ungespeicherter Änderungen. */
export function BelegBuchen({
  f,
  aktionen,
  kursAusstehend,
  datum,
  dubletten,
}: {
  f: DocumentFormState;
  aktionen: ReturnType<typeof useBelegAktionen>;
  kursAusstehend: Detail["kursAusstehend"];
  datum: string | null;
  dubletten: number;
}) {
  return (
    <ConfirmDialog
      open={aktionen.confirming}
      title="Beleg buchen?"
      facts={[
        ...(f.supplierName.trim() ? [{ label: "Lieferant", value: f.supplierName.trim() }] : []),
        ...(f.documentDate ? [{ label: "Belegdatum", value: formatDate(f.documentDate) }] : []),
        ...(f.belegBetrag === null
          ? []
          : [{ label: "Betrag", value: f.foreign ? `${formatDecimal(f.belegBetrag)} ${f.currencyCode}` : formatEuro(f.belegBetrag), strong: true }]),
        ...(aktionen.umsatz ? [{ label: "Bankumsatz", value: umsatzText(aktionen.umsatz) }] : []),
      ]}
      // Gibt es noch einen offenen Beleg, ist „Buchen und weiter“ die Hauptaktion, „Buchen“ bleibt auf dem Beleg (#1975)
      confirmLabel={aktionen.umsatz ? "Buchen und zuordnen" : aktionen.weiterMoeglich ? "Buchen und weiter" : "Buchen"}
      // Ohne weiteren offenen Beleg meldet die Seite danach, dass alle geprüft sind
      // Mit Bankumsatz bleibt die Seite auf dem Beleg: Dort steht danach die Zahlung
      onConfirm={() => aktionen.bookNow(!aktionen.umsatz)}
      zweite={aktionen.weiterMoeglich && !aktionen.umsatz ? { label: "Buchen", onConfirm: () => aktionen.bookNow(false) } : undefined}
      onClose={() => aktionen.setConfirming(false)}
      gesperrt={aktionen.buchenGesperrt}
    >
      {datum && (
        <p>
          <strong>{datum}</strong>
        </p>
      )}
      {kursAusstehend ? (
        <p>Der Umrechnungskurs für {kursMonatKurz(kursAusstehend)} fehlt in Haben. Der Beleg wartet. Sobald der Kurs da ist, versucht Haben ihn zu buchen.</p>
      ) : (
        <p>
          Der Beleg wird gebucht und festgeschrieben{aktionen.umsatz && ", der Bankumsatz ihm zugeordnet"}. Danach ist der Beleg nicht mehr änderbar
          {aktionen.umsatz && "; die Zuordnung hebst du im Bankabgleich wieder auf"}.
        </p>
      )}
      {aktionen.gesellschafter && (
        <>
          <p>Privat bezahlt oder mit Privatanteil: Die Einlage bzw. Entnahme gehört dem Gesellschafter, den du hier wählst.</p>
          <GbrPartnerSelect {...aktionen.gesellschafter} />
          {/* Der Grund der Sperre steht neben dem Knopf (DESIGN.md, Gesperrte Knöpfe) */}
          {aktionen.buchenGesperrt && <p className="small muted">Gebucht wird, sobald du den Gesellschafter gewählt hast.</p>}
        </>
      )}
      {dubletten > 0 && (
        <p>
          <strong>Mögliche Dublette:</strong> Vom selben Lieferanten gibt es schon {gleicheNummerText(dubletten)} mit dieser Rechnungsnummer. Ist es dieselbe
          Rechnung, stünde die Ausgabe nach dem Buchen doppelt in den Büchern, mit Vorsteuerabzug auch die Vorsteuer.
        </p>
      )}
      <BewirtungVorBuchen f={f} />
      <UstIdVorBuchen open={aktionen.confirming} reverseCharge={f.reverseCharge} contactId={f.supplierContactId} ustId={f.supplierUstId} />
    </ConfirmDialog>
  );
}
