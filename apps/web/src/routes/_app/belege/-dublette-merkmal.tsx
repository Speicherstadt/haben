import { Link } from "@tanstack/react-router";
import { Status } from "../../../components/Status.tsx";
import { dublettenText } from "../../../lib/belegliste.ts";
import { formatDate } from "../../../lib/format.ts";
import type { getDocuments } from "../../../server/functions/documents.ts";

type Dublette = NonNullable<Awaited<ReturnType<typeof getDocuments>>["documents"][number]["dublette"]>;

/**
 * Merkmal unter einer Zeile der Belegliste (#1599): derselbe Lieferant hat die Rechnungsnummer noch auf einem anderen
 * Beleg. Der Link führt zum jüngsten davon; dessen Seite nennt weitere. Er steht neben dem Link der Zeile, nicht darin.
 *
 * Welcher Beleg gemeint ist, sagt `aria-label` als ein Text: Aus einzelnen Textknoten der ersten Antwort des Servers macht
 * Chromium „GmbHRE-4711“.
 */
export function DubletteMerkmal({ dublette }: { dublette: Dublette }) {
  const { id, supplierName, invoiceNumber, documentDate, anzahl } = dublette;
  const text = dublettenText(anzahl);
  const ziel = `${supplierName} ${invoiceNumber}${documentDate ? ` vom ${formatDate(documentDate)}` : ""}`;
  return (
    <Link to="/belege/$id" params={{ id }} className="dublette-merkmal" aria-label={`${text}${anzahl === 1 ? " von" : ", darunter"} ${ziel}`}>
      <Status tone="warn" emphasis="notice" inline>
        {text}
      </Status>
    </Link>
  );
}
