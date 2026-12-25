import type { ERechnungAbschnitt, ERechnungAnsicht as Ansicht } from "@haben/dokumente";

/**
 * Darstellung einer E-Rechnung, allein aus ihrem XML (#3902): alle Angaben nach den Gruppen der EN 16931 und die Anhänge.
 * Die Nummer einer Angabe (BT) steht beim Überfahren ihres Namens. Adressen aus der Rechnung sind nur Text, nichts lädt sie.
 */
export function ERechnungAnsicht({ belegId, ansicht }: { belegId: string; ansicht: Ansicht }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: Der Bereich rollt und nimmt dafür den Fokus an (WCAG 2.1.1)
    <section className="e-rechnung" aria-label="E-Rechnung" tabIndex={0}>
      <Abschnitt abschnitt={ansicht.alles} ebene={0} />
      {ansicht.gekuerzt && <p className="muted">Die Rechnung ist zu groß, um alles zu zeigen. Vollständig ist die Datei.</p>}
      {ansicht.anhaenge.length > 0 && (
        <>
          <h3>Anhänge</h3>
          <ul>
            {ansicht.anhaenge.map((anhang, nr) => (
              <li key={nr}>
                {anhang.groesse === undefined ? (
                  <span>{anhang.name}</span>
                ) : (
                  <a href={`/api/beleganhang/${belegId}/${nr}`} download>
                    {anhang.name}
                  </a>
                )}
                {[anhang.kennung, anhang.beschreibung, anhang.adresse, ...(anhang.weitere ?? [])].map(
                  (angabe, stelle) =>
                    angabe && (
                      <span key={stelle} className="muted">
                        {" "}
                        · {angabe}
                      </span>
                    ),
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {ansicht.prozess.map((abschnitt, nr) => (
        <Abschnitt key={nr} abschnitt={abschnitt} ebene={1} />
      ))}
    </section>
  );
}

function Abschnitt({ abschnitt, ebene }: { abschnitt: ERechnungAbschnitt; ebene: number }) {
  // Je Ebene eine Stufe, damit die Überschriften die Gliederung wiedergeben
  const Titel = ebene === 0 ? "h2" : ebene === 1 ? "h3" : "h4";
  return (
    <div className={ebene > 1 ? "e-rechnung-untergruppe" : undefined}>
      <Titel>{abschnitt.titel}</Titel>
      {abschnitt.zeilen.length > 0 && (
        <dl className="e-rechnung-angaben">
          {abschnitt.zeilen.map((zeile, nr) => (
            <div key={nr}>
              <dt title={zeile.bt}>{zeile.name}</dt>
              <dd className={/^BT-(84|91)$/.test(zeile.bt ?? "") ? "mono" : undefined}>{zeile.wert}</dd>
            </div>
          ))}
        </dl>
      )}
      {abschnitt.abschnitte.map((inneres, nr) => (
        <Abschnitt key={nr} abschnitt={inneres} ebene={ebene + 1} />
      ))}
    </div>
  );
}
