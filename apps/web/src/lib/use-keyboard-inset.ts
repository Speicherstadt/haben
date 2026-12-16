import { type RefObject, useLayoutEffect } from "react";
import { sheetInset } from "./sheet-inset.ts";

/**
 * Ein Blatt von unten endet über der Bildschirmtastatur: setzt `--sheet-bottom` und `--sheet-height` am Dialog aus
 * `visualViewport` (sheetInset). Gilt für die Auswahl (`OptionSheet`) und das Blatt einer Position im Beleg.
 */
export function useKeyboardInset(dialogRef: RefObject<HTMLDialogElement | null>) {
  // Vor dem ersten Bild, sonst springt das Blatt, wenn die Tastatur schon offen ist
  useLayoutEffect(() => {
    const sheet = dialogRef.current;
    const viewport = window.visualViewport;
    if (!sheet || !viewport) return;
    const measure = () => {
      const inset = sheetInset({ windowHeight: window.innerHeight, visibleHeight: viewport.height, visibleTop: viewport.offsetTop });
      sheet.style.setProperty("--sheet-bottom", `${inset.bottom}px`);
      sheet.style.setProperty("--sheet-height", `${inset.height}px`);
    };
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
    };
  }, [dialogRef]);
}
