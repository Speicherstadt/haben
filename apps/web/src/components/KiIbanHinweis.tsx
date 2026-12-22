import { gruppierteIban } from "@haben/core";
import { useId } from "react";
import type { KiIbanAbweichung } from "../server/modules/belege/index.ts";
import { Icon } from "./Icon.tsx";

/**
 * Von der KI gelesene IBAN gegen die des Kontakts am Beleg (#487), im Aufbau von IbanCheck. Nur ein Hinweis: Die KI kann
 * sich verlesen, deshalb gibt es hier nichts zu entscheiden, und unter Überweisungen bleibt der Beleg wählbar.
 */
export function KiIbanHinweis({ abweichung }: { abweichung: KiIbanAbweichung | null }) {
  const headingId = useId();
  if (!abweichung) return null;
  const { kontaktIban, geleseneIban, fundstelle } = abweichung;
  return (
    <section className="banner" aria-labelledby={headingId} style={{ flexDirection: "column", gap: 8 }}>
      <h2 id={headingId} style={{ margin: 0, fontSize: 15, display: "flex", gap: 8, alignItems: "center" }}>
        <Icon name="alert" />
        Bankverbindung prüfen
      </h2>
      <p style={{ margin: 0 }}>
        Die KI hat auf dem Beleg eine andere IBAN gelesen, als im Kontakt des Lieferanten steht. Das kann ein Lesefehler sein: Vergleiche sie mit dem Beleg.
        Steht sie wirklich so da, prüfe sie vor dem Bezahlen über einen bekannten Weg beim Lieferanten, nicht über Telefonnummer oder E-Mail aus dieser
        Rechnung. Eine ausgetauschte Bankverbindung ist ein bekanntes Muster für Betrug.
      </p>
      {/* Kurze Begriffe: So steht jede IBAN auch am Handy in einer Zeile, und beide lassen sich vergleichen */}
      <dl className="facts" style={{ maxWidth: 520 }}>
        <dt>Im Kontakt</dt>
        <dd className="mono">{gruppierteIban(kontaktIban)}</dd>
        <dt>Auf dem Beleg</dt>
        <dd className="mono">{gruppierteIban(geleseneIban)}</dd>
      </dl>
      {fundstelle && <p style={{ margin: 0, overflowWrap: "anywhere" }}>Fundstelle auf dem Beleg: „{fundstelle}“</p>}
      <p className="small" style={{ margin: 0 }}>
        Überweisungen aus Haben gehen weiter an die IBAN des Kontakts.
      </p>
    </section>
  );
}
