import type { ERechnungAbschnitt, ERechnungAnsicht as Ansicht, ERechnungPosition } from "@haben/dokumente";
import { codeTeile } from "@haben/dokumente/e-rechnung-marke";
import { useId, useState } from "react";
import { EinklappAbschnitt } from "./firma/EinklappAbschnitt.tsx";

/** Wo die `nr`-te eingebettete Datei liegt; ohne Angabe (noch nichts gespeichert) steht nur ihr Name da */
export type AnhangAdresse = (nr: number) => string;

/** Betrag und Satz bleiben beisammen: Vor €, %, ¥ oder einem Währungscode bricht keine Zeile um */
const unteilbar = (text: string) => text.replace(/(\d) (?=%|\p{Sc}|[A-Z]{3}\b)/gu, "$1\u00a0");

/** Nummern und Kennungen, die eine Übersetzung im Browser nicht verändern darf */
const KENNUNGEN = /^BT-(1|31|32|48|63|83|84|85|86|91)$/;

/** Gesamt und Zahlbetrag sind fett; lange Werte bekommen die volle Breite statt der schmalen Wertspalte */
function zeilenKlasse(zeile: { wert: string; bt?: string }, summen: boolean | undefined): string | undefined {
  if (summen && /^BT-11[25]$/.test(zeile.bt ?? "")) return "e-rechnung-gesamt";
  const gelesen = codeTeile(zeile.wert)
    .map((teil) => teil.text)
    .join("");
  return gelesen.length > 40 || gelesen.includes("\n") ? "e-rechnung-lang" : undefined;
}

/** Text mit Codes: gelesen wird der Name, „Name (Code)“ steht im Tooltip */
function Text({ wert }: { wert: string }) {
  return codeTeile(wert).map((teil, nr) =>
    teil.tooltip ? (
      <span key={nr} className="e-rechnung-code" title={teil.tooltip}>
        {unteilbar(teil.text)}
      </span>
    ) : (
      unteilbar(teil.text)
    ),
  );
}

/**
 * Darstellung einer E-Rechnung, allein aus ihrem XML (#3902): alle Angaben nach den Gruppen der EN 16931 und die Anhänge.
 * Die Nummer einer Angabe (BT) steht beim Überfahren ihres Namens. Adressen aus der Rechnung sind nur Text, nichts lädt sie.
 */
export function ERechnungAnsicht({ ansicht, anhangAdresse }: { ansicht: Ansicht; anhangAdresse?: AnhangAdresse | undefined }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: Der Bereich rollt und nimmt dafür den Fokus an (WCAG 2.1.1)
    <section className="e-rechnung" aria-label="E-Rechnung" tabIndex={0}>
      <Abschnitt abschnitt={ansicht.alles} ebene={0} />
      {ansicht.gekuerzt && <p className="muted">Die Rechnung ist zu groß, um alles zu zeigen. Vollständig ist die Datei.</p>}
      {ansicht.anhaenge.length > 0 && <Anhaenge anhangAdresse={anhangAdresse} anhaenge={ansicht.anhaenge} />}
      {ansicht.prozess.map((abschnitt, nr) => (
        <Abschnitt key={nr} abschnitt={abschnitt} ebene={1} />
      ))}
    </section>
  );
}

function Anhaenge({ anhangAdresse, anhaenge }: { anhangAdresse: AnhangAdresse | undefined; anhaenge: Ansicht["anhaenge"] }) {
  const id = useId();
  const [offen, setOffen] = useState(false);
  return (
    <EinklappAbschnitt id={id} titel="Anhänge" kurz={anhaenge.length === 1 ? "1 Datei" : `${anhaenge.length} Dateien`} offen={offen} onOffen={setOffen}>
      <ul className="e-rechnung-anhaenge">
        {anhaenge.map((anhang, nr) => {
          const angaben = [anhang.kennung, anhang.beschreibung, anhang.adresse, ...(anhang.weitere ?? [])].filter(Boolean);
          return (
            <li key={nr}>
              {anhang.groesse === undefined || !anhangAdresse ? (
                <span>{anhang.name}</span>
              ) : (
                <a href={anhangAdresse(nr)} download>
                  {anhang.name}
                </a>
              )}
              {angaben.length > 0 && (
                <span className="muted">
                  <Text wert={angaben.join(" · ")} />
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </EinklappAbschnitt>
  );
}

function Abschnitt({ abschnitt, ebene }: { abschnitt: ERechnungAbschnitt; ebene: number }) {
  const id = useId();
  const [offen, setOffen] = useState(false);
  // Je Ebene eine Stufe, damit die Überschriften die Gliederung wiedergeben
  const Titel = ebene === 0 ? "h2" : ebene === 1 ? "h3" : "h4";
  if (abschnitt.kurz !== undefined) {
    return (
      <EinklappAbschnitt id={id} titel={abschnitt.titel} kurz={<Text wert={abschnitt.kurz} />} offen={offen} onOffen={setOffen} ebene={3}>
        <Inhalt abschnitt={abschnitt} ebene={ebene} />
      </EinklappAbschnitt>
    );
  }
  return (
    <div className={ebene > 1 ? "e-rechnung-untergruppe" : undefined}>
      <Titel>{abschnitt.titel}</Titel>
      <Inhalt abschnitt={abschnitt} ebene={ebene} />
    </div>
  );
}

function Inhalt({ abschnitt, ebene }: { abschnitt: ERechnungAbschnitt; ebene: number }) {
  return (
    <>
      {abschnitt.text && (
        // Ein Block, damit die Zeilen nicht den Feldabstand des Aufklappbereichs bekommen
        <div>
          {abschnitt.text.map((zeile, nr) => (
            <p key={nr} className="e-rechnung-text" translate="no">
              <Text wert={zeile} />
            </p>
          ))}
        </div>
      )}
      {abschnitt.positionen && <Positionen positionen={abschnitt.positionen} />}
      {abschnitt.zeilen.length > 0 && (
        <dl className={abschnitt.summen ? "e-rechnung-angaben e-rechnung-summen" : "e-rechnung-angaben"}>
          {abschnitt.zeilen.map((zeile, nr) => (
            <div key={nr} className={zeilenKlasse(zeile, abschnitt.summen)}>
              <dt title={zeile.bt}>
                <Text wert={zeile.name} />
              </dt>
              <dd className={/^BT-(84|91)$/.test(zeile.bt ?? "") ? "mono" : undefined} translate={KENNUNGEN.test(zeile.bt ?? "") ? "no" : undefined}>
                <Text wert={zeile.wert} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {abschnitt.abschnitte.map((inneres, nr) => (
        <Abschnitt key={nr} abschnitt={inneres} ebene={ebene + 1} />
      ))}
    </>
  );
}

function Positionen({ positionen }: { positionen: ERechnungPosition[] }) {
  return (
    <table className="e-rechnung-positionen" aria-label="Positionen">
      <thead>
        <tr>
          <th scope="col">Pos.</th>
          <th scope="col">Beschreibung</th>
          <th scope="col">Netto</th>
        </tr>
      </thead>
      <tbody>
        {positionen.map((position, nr) => (
          <tr key={nr}>
            <td>
              <Text wert={position.nummer} />
            </td>
            <td>
              <Text wert={position.name} />
              {[position.rechnung, ...position.weitere].map(
                (zeile, stelle) =>
                  zeile && (
                    <span key={stelle} className="muted">
                      <Text wert={zeile} />
                    </span>
                  ),
              )}
            </td>
            <td>
              <Text wert={position.betrag} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
