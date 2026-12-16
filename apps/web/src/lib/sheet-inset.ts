/** Wo das Blatt von unten (`components/OptionSheet.tsx`) über der Bildschirmtastatur endet, ohne DOM */

export interface SheetInset {
  /** Abstand des Blatts vom unteren Rand des Layouts: so hoch wie die Bildschirmtastatur */
  bottom: number;
  /** Sichtbare Höhe über der Tastatur */
  height: number;
}

/**
 * Das Blatt endet über der Bildschirmtastatur. Safari am iPhone und Chrome unter Android legen sie über die Seite, das
 * Layout behält seine Höhe; was frei bleibt, nennt `visualViewport` (Höhe und Versatz nach oben, wenn der Browser die
 * Ansicht verschoben hat). Ohne Tastatur ist der Abstand 0.
 */
export function sheetInset({ windowHeight, visibleHeight, visibleTop }: { windowHeight: number; visibleHeight: number; visibleTop: number }): SheetInset {
  return { bottom: Math.max(0, Math.round(windowHeight - visibleHeight - visibleTop)), height: Math.round(visibleHeight) };
}
