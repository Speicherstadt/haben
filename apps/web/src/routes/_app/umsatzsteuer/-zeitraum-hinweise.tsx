import { isZmJahr, periodKey } from "@haben/core";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { EricHinweis } from "../../../components/EricHinweis.tsx";
import { Icon } from "../../../components/Icon.tsx";
import type { PageData } from "./-zeitraum-quellen.tsx";
import { FirmendatenFehlen } from "../../../components/FirmendatenFehlen.tsx";
import { VORPRUEFUNG_ZIEL_NAME, vorpruefungZiel } from "../../../lib/vorpruefung-ziel.ts";
import { NewTabLink } from "../../../components/NewTabLink.tsx";

const ELSTER_ABGABE_DOCS = "https://haben.app/elster-mein-elster.html#xml-import-in-mein-elster";

/**
 * Die Hinweise über den Kennzahlen (#1253). Was das Senden hindert oder Zahlen verfälscht, bleibt je ein eigener Hinweis:
 * Zeitraum, Firmendaten und die Warnungen der Vorprüfung. Die Einrichtung (ERiC, Hersteller-ID) steht für sich, die
 * Hersteller-ID in einem Satz. Die übrigen Hinweise mit Link, die der Vorprüfung ohne Warnung und der Verweis auf die
 * Zusammenfassende Meldung, stehen gebündelt in einem Hinweis.
 */
export function ZeitraumHinweise({ data }: { data: PageData }) {
  const offen = data.current?.status !== "sent";
  const vorpruefung = offen ? data.preflight : [];
  const mitLink = (issue: PageData["preflight"][number]) => (
    <>
      {issue.text} <Link {...vorpruefungZiel(issue, data.period)}>{VORPRUEFUNG_ZIEL_NAME[issue.link]}</Link>
    </>
  );
  const ruhig: { key: string; inhalt: ReactNode }[] = vorpruefung
    .filter((issue) => issue.tone === "info")
    .map((issue) => ({ key: issue.text, inhalt: mitLink(issue) }));
  if (data.figures.kz21 !== 0 || data.figures.kz41 !== 0) {
    ruhig.push({
      key: "zm",
      inhalt: (
        <>
          {data.figures.kz41 !== 0 ? "Leistungen und Lieferungen ins EU-Ausland (Kz 21, 41)" : "Leistungen ins EU-Ausland (Kz 21)"} meldest du{" "}
          {isZmJahr(data.zmZeitraum) ? "einmal im Jahr" : "je Quartal"} zusätzlich dem BZSt.{" "}
          <Link to="/umsatzsteuer/zm/$quartal" params={{ quartal: periodKey(data.zmZeitraum) }}>
            Zur Zusammenfassenden Meldung
          </Link>
        </>
      ),
    });
  }
  return (
    <>
      {data.mode === "simuliert" && <EricHinweis />}
      {!data.herstellerIdConfigured && offen && (
        <div className="banner banner-info" role="status">
          <Icon name="info" />
          <span>
            Ohne eigene Hersteller-ID gibst du in Mein ELSTER ab: Entwurf speichern, „XML für Mein ELSTER“ herunterladen und dort im Formular
            Umsatzsteuer-Voranmeldung unter Datenübernahme › XML-Import hochladen. <NewTabLink href={ELSTER_ABGABE_DOCS}>Abgabe in Mein ELSTER</NewTabLink>
          </span>
        </div>
      )}
      {data.periodProblem && (
        <div className="banner" role="status">
          <Icon name="alert" />
          <span>{data.periodProblem}</span>
        </div>
      )}
      {data.companyIssues.length > 0 && (
        <div className="banner" role="status">
          <Icon name="alert" />
          <span>
            <FirmendatenFehlen saetze={data.companyIssues} />
          </span>
        </div>
      )}
      {vorpruefung
        .filter((issue) => issue.tone === "warn")
        .map((issue) => (
          <div key={issue.text} className="banner" role="status">
            <Icon name="alert" />
            <span>{mitLink(issue)}</span>
          </div>
        ))}
      {ruhig.length > 0 && (
        <div className="banner banner-info" role="status">
          <Icon name="info" />
          {ruhig.length === 1 ? (
            <span>{ruhig[0]?.inhalt}</span>
          ) : (
            <ul className="banner-list">
              {ruhig.map((hinweis) => (
                <li key={hinweis.key}>{hinweis.inhalt}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

/**
 * Ob ein Kleinunternehmer den Zeitraum meldet: `pflichtig` wie bei den Fristen. Schuldet er darin Steuer und ist er trotzdem
 * nicht zu melden, passt er nicht zur Einstellung (`periodProblem` sagt es) oder liegt vor der ersten Voranmeldung aus Haben;
 * „keine Voranmeldung“ stünde dann neben einer Zahllast. Eine gesendete (`gesendet`, auch im Entwurf ihrer Berichtigung) ist
 * zu berichtigen, auch wenn eine Gutschrift die Steuer danach aufhebt
 */
export function KleinunternehmerHinweis({ pflichtig, schuldetSelbst, gesendet }: { pflichtig: boolean; schuldetSelbst: boolean; gesendet: boolean }) {
  if (!pflichtig && (schuldetSelbst || gesendet)) return null;
  return (
    <div className="banner banner-info" role="status">
      <Icon name="info" />
      <span>
        {pflichtig
          ? "Auch als Kleinunternehmer (§ 19 UStG) gibst du für diesen Zeitraum eine Voranmeldung ab, weil du darin selbst Umsatzsteuer schuldest, etwa für Leistungen ausländischer Unternehmer an dich (Reverse Charge) oder für Ware aus der EU (innergemeinschaftlicher Erwerb). Das verlangt §\u00a018 Abs.\u00a04a UStG."
          : "Für diesen Zeitraum ist keine Steuer gebucht, die du selbst schuldest, etwa für Leistungen ausländischer Unternehmer an dich (Reverse Charge) oder für Ware aus der EU (innergemeinschaftlicher Erwerb). Dann gibst du als Kleinunternehmer (§ 19 UStG) in der Regel keine Voranmeldung ab. Nötig ist sie bei Ist-Versteuerung für eine Leistung aus der Zeit vor deinem Wechsel, die dir jetzt bezahlt wird."}
      </span>
    </div>
  );
}
