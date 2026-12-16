import { useEffect, useRef } from "react";

/**
 * Ein Klick auf das Label von Field (id `<id>-label`) wird als Klick auf das Feld weitergereicht; er soll nur fokussieren
 * wie bei `<select>`. Markiert wird der Klick auf das Label, nicht der Druck auf das Feld: So öffnet auch ein Klick ohne
 * Maustaste, etwa die Standardaktion eines Screenreaders, die Liste (Auswahl, Combobox im Blatt). Wer die Marke liest,
 * setzt sie zurück.
 */
export function useLabelClick(id: string | undefined) {
  const fromLabelClick = useRef(false);
  useEffect(() => {
    const fieldLabel = id ? document.getElementById(`${id}-label`) : null;
    if (!id || !fieldLabel) return;
    const markLabelClick = () => {
      // Ein gesperrtes Feld (disabled oder im gesperrten fieldset beim Speichern) bekommt den Klick nicht; sonst schluckte
      // die Marke den ersten echten Klick danach
      if (!document.getElementById(id)?.matches(":disabled")) fromLabelClick.current = true;
    };
    fieldLabel.addEventListener("click", markLabelClick);
    return () => fieldLabel.removeEventListener("click", markLabelClick);
  }, [id]);
  return fromLabelClick;
}
