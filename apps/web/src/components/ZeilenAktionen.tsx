import { ButtonTip } from "./ButtonTip.tsx";
import { Icon } from "./Icon.tsx";
import { type ActionMenuItem, MoreActionsMenu } from "./MoreActionsMenu.tsx";
import { NewTabLink } from "./NewTabLink.tsx";

export type ZeilenAktionenProps = {
  /** Eindeutiger Name des Belegs für `aria-label`, z. B. „Rechnung 2026-001“ oder „Entwurf, Muster GmbH“ */
  name: string;
  /** PDF-Endpunkt ohne `?download` (Inline-Ansicht zum Drucken); mit `?download` wird die Datei geladen */
  pdfUrl?: string;
  /** Zusätzliche kontextabhängige Aktionen für das `⋯`-Menü (z. B. Öffnen, Duplizieren) */
  items: ActionMenuItem[];
  /** Sperrt alle Menüaktionen, solange eine Aktion läuft (z. B. Duplizieren) */
  busy?: boolean;
};

/**
 * Baut die Einträge für das `⋯`-Menü einer Belegzeile.
 * Auf schmalen Bildschirmen kommen „PDF herunterladen“ und „Drucken“ nach vorn ins Menü,
 * weil die beiden Direktknöpfe dort per CSS ausgeblendet sind.
 */
export function baueZeilenMenue({
  pdfUrl,
  items,
  includePdf = false,
  busy = false,
}: {
  pdfUrl?: string;
  items: ActionMenuItem[];
  includePdf?: boolean;
  busy?: boolean;
}): ActionMenuItem[] {
  const rest = busy ? items.map((item) => (item.href ? item : { ...item, disabled: true })) : items;
  if (!includePdf || !pdfUrl) return rest;
  const pdfItems: ActionMenuItem[] = [
    { key: "pdf-download", label: "PDF herunterladen", icon: "download", href: `${pdfUrl}?download` },
    { key: "pdf-print", label: "Drucken", icon: "printer", href: pdfUrl, newTab: true },
  ];
  if (rest.length === 0) return pdfItems;
  return [...pdfItems, { ...rest[0]!, trenner: true }, ...rest.slice(1)];
}

/**
 * Kompakte Schnellaktionen rechts in einer Beleglisten-Zeile (#3468):
 * Herunterladen, Drucken (neues Tab mit Inline-PDF) und `⋯`-Menü.
 * Steht als Geschwisterelement neben dem `<Link className="table-row">` in `.doc-wrap`,
 * damit keine interaktiven Elemente in einem `<a>` verschachtelt werden.
 */
export function ZeilenAktionen({ name, pdfUrl, items, busy = false }: ZeilenAktionenProps) {
  const menueItems = baueZeilenMenue({ pdfUrl, items, includePdf: false, busy });
  const schmalMenueItems = baueZeilenMenue({ pdfUrl, items, includePdf: true, busy });

  return (
    <div className="zeilen-aktionen">
      {pdfUrl && (
        <>
          <a href={`${pdfUrl}?download`} className="btn btn-icon btn-ghost zeilen-aktionen-direkt" aria-label={`PDF herunterladen: ${name}`}>
            <Icon name="download" size={16} />
            <ButtonTip>PDF herunterladen</ButtonTip>
          </a>
          <NewTabLink href={pdfUrl} className="btn btn-icon btn-ghost zeilen-aktionen-direkt" aria-label={`Drucken: ${name}`}>
            <Icon name="printer" size={16} />
            <ButtonTip>Drucken</ButtonTip>
          </NewTabLink>
        </>
      )}
      <div className="zeilen-aktionen-menue-desktop">
        <MoreActionsMenu label={`Weitere Aktionen: ${name}`} items={menueItems} ghost schwebend />
      </div>
      <div className="zeilen-aktionen-menue-mobil">
        <MoreActionsMenu label={`Aktionen: ${name}`} items={schmalMenueItems} ghost schwebend />
      </div>
    </div>
  );
}
