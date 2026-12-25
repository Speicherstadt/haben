import { Link } from "@tanstack/react-router";

/** Über der Rechnungsliste (#2638): der Weg zur gemeinsamen Freigabe, sobald ein Fremdsystem mehrere Entwürfe angelegt hat */
export function FreigabeHinweis({ rechnungen }: { rechnungen: readonly { kind: string; status: string; externalSource: string | null }[] }) {
  const anzahl = rechnungen.filter((r) => r.kind === "rechnung" && r.status === "draft" && r.externalSource !== null).length;
  if (anzahl < 2) return null;
  return (
    <div className="banner banner-info">
      <span>
        {anzahl} Entwürfe aus einem Fremdsystem warten. <Link to="/rechnungen/freigeben">Gemeinsam prüfen und festschreiben</Link>
      </span>
    </div>
  );
}
