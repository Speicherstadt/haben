/**
 * Lage der aufgeklappten Liste (`OptionList`) für Browser ohne CSS Anchor Positioning. Die Liste liegt auch dort als
 * Popover in der obersten Ebene, `position: fixed` am Fenster; diese Rechnung ersetzt, was sonst `position-area` und
 * `position-try-fallbacks` in styles.css tun: unter dem Feld, sonst darüber, sonst auf der Seite mit mehr Platz gekürzt,
 * rechtsbündig, wenn sie rechts nicht passt. Ob sie zu sehen ist, entscheidet `useTopLayer` für beide Wege.
 */

/** Abstand zwischen Feld und Liste und zwischen Liste und Fensterrand, wie `margin-block` in styles.css */
export const GAP = 4;
/** Abstand zum seitlichen Fensterrand, wie `margin-inline-end` in styles.css */
export const SIDE = 8;

export interface Edges {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface FallbackPosition {
  /** Abstand der Oberkante zum Fenster oben, null wenn die Liste nach oben aufgeht */
  top: number | null;
  /** Abstand der Unterkante zum Fenster unten, null wenn die Liste nach unten aufgeht */
  bottom: number | null;
  left: number;
  maxHeight: number;
}

/**
 * Steht die Liste rechtsbündig am Feld? Nur wenn sie breiter ist als das Feld und linksbündig über den rechten Rand ragte,
 * etwa die Steuersätze am schmalen Feld des Belegs. `right` ist der rechte Rand des sichtbaren Teils. Gilt für beide Wege;
 * mit Anchor Positioning setzt `useTopLayer` danach `data-align="end"`, weil Chrome höchstens fünf Ausweichlagen probiert
 * und die senkrechten sie schon brauchen.
 */
export const alignsEnd = (field: Edges, width: number, right: number) => width > field.right - field.left && field.left + width > right - SIDE;

/** Der sichtbare Teil des Fensters, in dessen Koordinaten; beim Zoomen am Handy nur ein Ausschnitt */
export interface Visible {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * Wohin die Liste aufklappt. `field` ist der Rahmen des Felds, `height` die Höhe des Inhalts der Liste, `maxAllowed` die
 * Obergrenze aus dem CSS (etwa 560px oder 70dvh) und `width` die Breite der Liste, mindestens die des Felds. `viewport`
 * ist das Fenster, an dem `position: fixed` misst; `visible` der Teil davon, den man sieht, ohne Bildschirmtastatur und
 * beim Zoomen nur der Ausschnitt (`visualViewport`), ohne Angabe das ganze Fenster.
 */
export function fallbackPosition({
  field,
  viewport,
  visible = { top: 0, bottom: viewport.height, left: 0, right: viewport.width },
  height,
  maxAllowed,
  width,
}: {
  field: Edges;
  viewport: { width: number; height: number };
  visible?: Visible;
  height: number;
  maxAllowed: number;
  width: number;
}): FallbackPosition {
  const below = visible.bottom - field.bottom - 2 * GAP;
  const above = field.top - visible.top - 2 * GAP;
  const wanted = Math.min(height, maxAllowed);
  // Erst ganz unten, dann ganz oben; passt sie nirgends ganz, auf der Seite mit mehr Platz
  const upward = wanted > below && (wanted <= above || above > below);
  const right = alignsEnd(field, width, visible.right);
  return {
    top: upward ? null : field.bottom + GAP,
    bottom: upward ? viewport.height - field.top + GAP : null,
    left: right ? Math.max(visible.left + SIDE, field.right - width) : field.left,
    maxHeight: Math.max(0, Math.floor(Math.min(maxAllowed, upward ? above : below))),
  };
}
