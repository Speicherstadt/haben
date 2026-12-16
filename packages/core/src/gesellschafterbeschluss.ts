import type { Abschluss } from "./hgb-abschluss.ts";
import type { Cents } from "./money.ts";
import type { Kontenrahmen } from "./posting.ts";
import { VORTRAG_ACCOUNTS } from "./vortrag.ts";

/** Beschluss einer Einpersonen-GmbH: § 46 Nr. 1, § 48 Abs. 3 GmbHG; keine eigene Entlastung (§ 47 Abs. 4).
 * https://www.gesetze-im-internet.de/gmbhg/__46.html, /__48.html, /__47.html
 * Ergebnisverwendung aus dem handelsrechtlichen Abschluss (§ 29 GmbHG), nicht aus steuerlichen Verlustbescheiden.
 */
export interface Gesellschafterbeschluss {
  version: 1;
  year: number;
  firma: { name: string; sitz: string; registergericht: string; registernummer: string };
  gesellschafter: string;
  ort: string;
  datum: string;
  fassungDatum: string;
  fassungBezeichnung: string;
  abschlussPruefwert: string;
  /** Bilanz, GuV und Kontensalden einschließlich Vorträgen; fehlt bei früheren Vorlagen. */
  abschlussZahlenPruefwert?: string;
  bilanzsumme: Cents;
  jahresergebnis: Cents;
  ergebnisvortrag: Cents;
  neuerVortrag: Cents;
}

/** Vortragskonten vor Verwendung; Soll-Saldo ist Verlust. Keine Rücklagenauflösung oder Ausschüttung. */
export function beschlussErgebnis(report: Abschluss, kontenrahmen: Kontenrahmen) {
  const konten = Object.values(VORTRAG_ACCOUNTS[kontenrahmen]);
  const ergebnisvortrag = 0 - (report.konten["passiva.A"] ?? []).filter((k) => konten.includes(k.account)).reduce((sum, k) => sum + k.saldo, 0);
  return { ergebnisvortrag, jahresergebnis: report.jahresergebnis, neuerVortrag: ergebnisvortrag + report.jahresergebnis };
}
