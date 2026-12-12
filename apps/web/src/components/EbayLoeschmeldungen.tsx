import { formatDateTime } from "../lib/format.ts";
import type { getEbayLoeschmeldungen } from "../server/functions/ebay-loeschung.ts";
import { Status } from "./Status.tsx";
import { EbayEmpfangEinrichtung } from "./EbayEmpfangEinrichtung.tsx";

export function EbayLoeschmeldungen({ stand }: { stand: Awaited<ReturnType<typeof getEbayLoeschmeldungen>> }) {
  if (!stand.sichtbar && !stand.anzahl) return null;
  return (
    <section className="card" id="ebay-loeschmeldungen" aria-labelledby="ebay-loeschmeldungen-titel">
      <h2 id="ebay-loeschmeldungen-titel">eBay-Kontolöschungen</h2>
      <EbayEmpfangEinrichtung stand={stand} />
      <p>
        Der Finanzabruf importiert keine Käuferdaten. Haben dokumentiert deshalb die Meldung und bewahrt die zugehörigen Finanzdaten nach § 147 AO auf.
        Buchungen werden nicht verändert.
      </p>
      <p className="muted">
        Dieses Ergebnis gilt für den eBay-Finanzabruf. Manuell angelegte Kontakte, Rechnungen und Daten anderer Anwendungen sind gesondert zu prüfen. Aus der
        Meldung werden keine Käuferkennungen gespeichert.
      </p>
      {!stand.anzahl ? (
        <p>Noch keine Meldungen eingegangen.</p>
      ) : (
        <>
          <p>
            {stand.anzahl} dokumentiert{stand.anzahl > 100 ? " · die letzten 100 Meldungen werden angezeigt" : ""}
          </p>
          <ul className="ebay-loeschmeldungen">
            {stand.meldungen.map((m) => (
              <li key={m.id}>
                <Status tone="ok">Dokumentiert</Status>
                <p>{m.ergebnis}</p>
                <p>
                  Gemeldet: {formatDateTime(m.eventAt)} · Dokumentiert: {formatDateTime(m.processedAt)}
                </p>
                <details>
                  <summary>Meldungskennung</summary>
                  <code>{m.id}</code>
                </details>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
