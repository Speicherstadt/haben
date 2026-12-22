import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useState } from "react";
import { errorMessage, fehlerFelder } from "../lib/format.ts";
import { getNaechstePersonenkonten, getPersonenkontoInhaber } from "../server/functions/contacts.ts";
import type { ContactInput } from "../server/modules/stammdaten/index.ts";
import type { Kontaktrollen } from "./ContactFormTeile.tsx";
import type { PersonenkontenStand, PersonenkontoFehler } from "./ContactPersonenkonten.tsx";

/**
 * Rollen, Vorschlag und Fehler der DATEV-Personenkonten im Kontaktformular (#1439). Das Formular holt die nächsten freien
 * Nummern selbst, sobald „Weitere Angaben“ offen steht: So sind sie frisch, und die Seiten und Dialoge mit dem Formular
 * brauchen sie nicht zu laden. Ohne Antwort nennt der Platzhalter den Bereich.
 */
export function usePersonenkonten(initial: ContactInput, offen: boolean) {
  const [rollen, setRollen] = useState<Kontaktrollen>({ isCustomer: initial.isCustomer ?? true, isSupplier: initial.isSupplier ?? false });
  const naechsteLaden = useServerFn(getNaechstePersonenkonten);
  const inhaberLaden = useServerFn(getPersonenkontoInhaber);
  const [naechste, setNaechste] = useState<PersonenkontenStand["naechste"]>(null);
  const [fehler, setFehler] = useState<PersonenkontoFehler | null>(null);

  const laden = useCallback(() => {
    naechsteLaden().then(setNaechste, () => setNaechste(null));
  }, [naechsteLaden]);
  useEffect(() => {
    if (offen) laden();
  }, [offen, laden]);

  /**
   * Zeigt einen Fehler an einer der Nummern am Feld statt unter dem Formular (DESIGN.md, Felder); false = er gehört nicht
   * hierher. Hat ein Kontakt die Nummer schon, kommt der Link zu ihm nach.
   */
  function zeigen(error: unknown, eingaben?: ContactInput): boolean {
    const rolle = (["debitor", "kreditor"] as const).find((r) => fehlerFelder(error).includes(`${r}Nr`));
    if (!rolle) return false;
    const aktiv = document.activeElement;
    const neu = { rolle, text: errorMessage(error), kontaktId: null, ansagen: aktiv instanceof HTMLInputElement && aktiv.name === `${rolle}Nr` };
    setFehler(neu);
    const nummer = eingaben?.[`${rolle}Nr`];
    if (nummer != null) {
      laden();
      inhaberLaden({ data: { rolle, nummer } }).then(
        // Nur solange dieselbe Meldung steht
        (kontaktId) => setFehler((jetzt) => (jetzt === neu ? { ...neu, kontaktId } : jetzt)),
        () => {},
      );
    }
    return true;
  }

  const zuruecksetzen = () => setFehler(null);
  const stand: PersonenkontenStand = {
    rollen: { debitor: rollen.isCustomer, kreditor: rollen.isSupplier },
    naechste,
    fehler,
    onBearbeitet: zuruecksetzen,
  };
  return { rollen, setRollen, stand, zeigen, zuruecksetzen };
}
