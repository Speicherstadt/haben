import { VorgangLink, vorgangZumBeleg } from "../../components/Ledger.tsx";

/**
 * Text einer Kassenzeile: bei einer Bareinnahme auf eine Rechnung bzw. einem Barbeleg ein Link dorthin, nach derselben Regel
 * wie Journal und Bankabgleich (vorgangZumBeleg, #2270); Einlage, Entnahme und Geldtransit bleiben Text
 */
export function KassenzeileText({ zeile, rolle }: { zeile: { invoiceId: string | null; documentId: string | null; text: string }; rolle: string }) {
  const ziel = vorgangZumBeleg(zeile);
  return ziel ? (
    <VorgangLink vorgang={ziel} rolle={rolle}>
      {zeile.text}
    </VorgangLink>
  ) : (
    zeile.text
  );
}
