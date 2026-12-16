import { BelegVorschau } from "../../components/BelegVorschau.tsx";
import { Icon } from "../../components/Icon.tsx";
import { vorgangZumBeleg } from "../../components/Ledger.tsx";
import { PdfVorschau } from "../../components/PdfVorschau.tsx";
import { PreviewDialog } from "../../components/PreviewDialog.tsx";
import type { Allocation } from "./-bank-daten.ts";

/** Offene Vorschau unter „Zugeordnet“: die Zuordnung, ihr Text als Titel und der Knopf, der den Fokus zurückbekommt */
export type OffeneVorschau = { a: Allocation; titel: string; knopf: HTMLButtonElement };

/**
 * Symbolknopf „Vorschau“ einer Zuordnung mit Rechnung oder Beleg (#2187). Ohne Ziel steht ein leerer Platz in Knopfgröße,
 * damit „Aufheben“ in allen Zeilen an derselben Stelle steht und kein Tipp aufs Auge ihn trifft
 */
export function VorschauKnopf({ a, titel, onOpen }: { a: Allocation; titel: string; onOpen: (offen: OffeneVorschau) => void }) {
  if (!vorgangZumBeleg(a)) return <span className="btn-icon btn-sm" aria-hidden="true" />;
  return (
    <button
      type="button"
      className="btn btn-sm btn-ghost btn-icon"
      aria-label={`Vorschau: ${titel}`}
      aria-haspopup="dialog"
      title="Vorschau"
      onClick={(e) => onOpen({ a, titel, knopf: e.currentTarget })}
    >
      <Icon name="eye" size={16} />
    </button>
  );
}

/**
 * Beleg oder gespeichertes PDF der Rechnung in der Überblendung der Belegeditoren (PreviewDialog), ohne Gestaltung: Die
 * Bankseite bleibt darunter mit Auswahl und Rollposition stehen, ihre Tastenkürzel ruhen, solange der Dialog offen ist
 */
export function ZuordnungVorschau({ offen, onClose }: { offen: OffeneVorschau; onClose: () => void }) {
  const ziel = vorgangZumBeleg(offen.a);
  if (!ziel || ziel.to === "/bank") return null;
  const { a } = offen;
  return (
    <PreviewDialog
      label={offen.titel}
      caption={ziel.to === "/rechnungen/$id" ? "Gespeichertes PDF" : (a.documentFilename ?? "")}
      onClosing={() => offen.knopf.focus()}
      onDismissed={() => {}}
      onClose={onClose}
      designPanel={null}
      designOpen={false}
      onToggleDesign={() => {}}
    >
      {ziel.to === "/rechnungen/$id" ? (
        <PdfVorschau src={`/api/rechnung/${ziel.id}/pdf`} title={`PDF: ${offen.titel}`} />
      ) : (
        <BelegVorschau beleg={{ id: ziel.id, mimeType: a.documentMimeType ?? "", filename: a.documentFilename ?? "" }} />
      )}
    </PreviewDialog>
  );
}
