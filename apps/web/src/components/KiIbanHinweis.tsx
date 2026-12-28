import { gruppierteIban } from "@haben/core";
import { useId, useState } from "react";
import { useRevealWhen } from "../lib/use-page-head.ts";
import type { KiIbanAbweichung } from "../server/modules/belege/index.ts";
import { Icon } from "./Icon.tsx";

/**
 * Die Abweichung, wenn sie erst auf der offenen Seite dazukam, etwa nach „Speichern“ mit einem neuen Kontakt. War sie
 * schon beim Laden da, null: Dann soll die Seite nicht springen.
 */
function useNeueAbweichung(abweichung: KiIbanAbweichung | null): string | null {
  const paar = abweichung && `${abweichung.kontaktIbans.join(" ")} ${abweichung.geleseneIban}`;
  const [stand, setStand] = useState({ paar, neu: false });
  if (stand.paar !== paar) setStand({ paar, neu: true });
  return stand.neu ? stand.paar : null;
}

/**
 * IBAN aus KI oder GiroCode gegen die des Kontakts am Beleg (#487), im Aufbau von IbanCheck. Nur ein Hinweis: Die KI kann
 * sich verlesen, deshalb gibt es hier nichts zu entscheiden, und unter Überweisungen bleibt der Beleg wählbar. Der Text
 * nennt weder „Rechnung“ noch „bezahlen“, denn er steht auch an einer Gutschrift.
 */
export function KiIbanHinweis({ abweichung }: { abweichung: KiIbanAbweichung | null }) {
  const headingId = useId();
  // Am Titel, nicht am ganzen Hinweis: Ist er höher als der freie Platz, stünden Titel und Handlung sonst hinter dem Kopf
  const ref = useRevealWhen<HTMLHeadingElement>(useNeueAbweichung(abweichung));
  if (!abweichung) return null;
  return (
    <section className="banner" aria-labelledby={headingId} style={{ flexDirection: "column", gap: 8 }}>
      <h2 ref={ref} id={headingId} style={{ margin: 0, fontSize: 16, display: "flex", gap: 8, alignItems: "center" }}>
        <Icon name="alert" />
        Bankverbindung prüfen
      </h2>
      <p style={{ margin: 0 }}>
        {abweichung.ausGirocode
          ? "Im GiroCode steht eine andere IBAN als im Kontakt des Lieferanten."
          : "Auf dem Beleg hat die KI eine andere IBAN gelesen, als im Kontakt des Lieferanten steht."}{" "}
        Prüfe sie, bevor du dorthin überweist. Eine ausgetauschte Bankverbindung ist ein bekanntes Muster für Betrug.
      </p>
      <dl className="facts facts-iban">
        <dt>Im Kontakt</dt>
        {abweichung.kontaktIbans.map((iban) => (
          <dd key={iban} className="mono" translate="no" style={{ gridColumn: 2 }}>
            {gruppierteIban(iban)}
          </dd>
        ))}
        <dt>{abweichung.ausGirocode ? "Im GiroCode" : "Auf dem Beleg"}</dt>
        <dd className="mono" translate="no">
          {gruppierteIban(abweichung.geleseneIban)}
        </dd>
      </dl>
      {abweichung.fundstelle && <p style={{ margin: 0, overflowWrap: "anywhere" }}>Fundstelle laut KI: „{abweichung.fundstelle}“</p>}
      <p style={{ margin: 0 }}>
        Es kann ein Lesefehler sein: Vergleiche zuerst mit dem Beleg. Steht die IBAN wirklich so da, frag beim Lieferanten über einen bekannten Weg nach, nicht
        über Telefonnummer oder E-Mail aus diesem Beleg. Überweisungen aus Haben gehen weiter an die IBAN im Kontakt.
      </p>
    </section>
  );
}

/**
 * Sagt die Abweichung kurz an (WCAG 4.1.3). Steht immer da, auch leer: Ein neu eingefügter Live-Bereich würde oft nicht
 * angesagt. Gehört hinter alle Hinweise der Seite; dazwischen nähme er ihnen den engeren Abstand (.banner + .banner).
 */
export function KiIbanAnsage({ abweichung }: { abweichung: KiIbanAbweichung | null }) {
  return (
    <span className="visually-hidden" role="status">
      {abweichung ? "Bankverbindung prüfen: andere IBAN auf dem Beleg" : ""}
    </span>
  );
}
