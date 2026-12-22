import { Link } from "@tanstack/react-router";
import { Status } from "../../../components/Status.tsx";
import { formatDate } from "../../../lib/format.ts";
import type { getDocuments } from "../../../server/functions/documents.ts";

type Dublette = NonNullable<Awaited<ReturnType<typeof getDocuments>>["documents"][number]["dublette"]>;

/**
 * Merkmal unter einer Zeile der Belegliste (#1599): derselbe Lieferant hat die Rechnungsnummer noch auf einem anderen
 * Beleg. Der Link führt zum jüngsten davon; dessen Seite nennt bis zu fünf weitere. Er steht neben dem Link der
 * Zeile, nicht darin; welcher Beleg gemeint ist, sagt sein Name dem Screenreader.
 */
export function DubletteMerkmal({ dublette }: { dublette: Dublette }) {
  const { id, supplierName, invoiceNumber, documentDate, anzahl } = dublette;
  return (
    <Link to="/belege/$id" params={{ id }} className="dublette-merkmal">
      <Status tone="warn" emphasis="notice" inline>
        {anzahl === 1 ? "Mögliche Dublette" : `${anzahl} mögliche Dubletten`}
        <span className="visually-hidden">
          {anzahl === 1 ? " von " : ", darunter "}
          {supplierName} {invoiceNumber}
          {documentDate && ` vom ${formatDate(documentDate)}`}
        </span>
      </Status>
    </Link>
  );
}
