import type { ReactNode } from "react";

/**
 * Ein Feld in der Zahlenzeile einer Position. Am Desktop benennt die Kopfzeile die Spalten, am Handy steht der Name
 * über dem Feld. Den zugänglichen Namen mit der Positionsnummer trägt das Feld selbst (aria-label), deshalb ist der
 * sichtbare Name für Screenreader ausgeblendet.
 */
export function LineCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="line-cell">
      <span className="line-cell-label" aria-hidden="true">
        {label}
      </span>
      {children}
    </label>
  );
}

/** Zelle mit mehreren Feldern (ComboField): kein `<label>`, weil es nur ein Feld benennen könnte; die Felder tragen `aria-label` */
export function LineGroupCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="line-cell">
      <span className="line-cell-label" aria-hidden="true">
        {label}
      </span>
      {children}
    </div>
  );
}

/** Der berechnete Betrag einer Position, am Handy mit Namen wie die Felder daneben */
export function LineAmount({ label, children, offen = false }: { label: string; children: ReactNode; offen?: boolean }) {
  return (
    // `offen`: Die Position ist noch unvollständig und zählt nicht zur Summe, ihr Betrag steht gedämpft
    <div className={offen ? "line-cell line-net line-net-offen" : "line-cell line-net"}>
      <span className="line-cell-label">{label}</span>
      <span className="line-net-value">{children}</span>
    </div>
  );
}
