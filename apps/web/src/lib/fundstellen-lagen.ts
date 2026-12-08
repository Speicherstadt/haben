import type { Box, Fundstelle } from "./fundstellen.ts";

/*
 * Platzierung der Box-Nummern auf einer Belegseite (#2028): sucht für jede Nummer eine Pixel-Lage neben ihrer Box, die
 * weder andere Nummern noch markierten Text oder übrige Textblöcke auf der Seite überdeckt.
 */

interface Recht {
  x: number;
  y: number;
  b: number;
  h: number;
}

const schnitt = (a: Recht, b: Recht): number =>
  Math.max(0, Math.min(a.x + a.b, b.x + b.b) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

const schnittSumme = (r: Recht, liste: readonly Recht[]): number => liste.reduce((s, o) => s + schnitt(r, o), 0);

/** Pixel-Lage `(x, y)` je Fundstellen-Nummer auf der ungedrehten Seite (`blatt` in CSS-Pixeln) */
export function nrLagen(
  funde: readonly Fundstelle[],
  text: readonly Box[],
  blatt: { breite: number; hoehe: number },
): Record<number, { x: number; y: number }> {
  const lagen: Record<number, { x: number; y: number }> = {};
  if (funde.length === 0 || blatt.breite <= 0 || blatt.hoehe <= 0) return lagen;
  const textRechte: Recht[] = text.map((t) => ({
    x: t.x * blatt.breite - 1,
    y: t.y * blatt.hoehe - 1,
    b: t.breite * blatt.breite + 2,
    h: t.hoehe * blatt.hoehe + 2,
  }));
  const boxRechte: Recht[] = funde.map((f) => ({
    x: f.box.x * blatt.breite - 2,
    y: f.box.y * blatt.hoehe - 2,
    b: f.box.breite * blatt.breite + 4,
    h: f.box.hoehe * blatt.hoehe + 4,
  }));
  const belegt: Recht[] = [];
  const ab = 3;
  const nrH = 16;
  for (const f of funde) {
    const nrB = Math.max(16, 8 + String(f.nr).length * 7);
    const bx = f.box.x * blatt.breite;
    const by = f.box.y * blatt.hoehe;
    const bb = f.box.breite * blatt.breite;
    const bh = f.box.hoehe * blatt.hoehe;
    const mitteY = by + (bh - nrH) / 2;
    const kandidaten: { x: number; y: number }[] = [
      { x: bx, y: by - ab - nrH },
      { x: bx - ab - nrB, y: mitteY },
      { x: bx + bb + ab, y: mitteY },
      { x: bx, y: by + bh + ab },
      { x: bx + bb - nrB, y: by - ab - nrH },
      { x: bx + bb - nrB, y: by + bh + ab },
    ];
    for (const dy of [-6, 6, -12, 12]) {
      kandidaten.push({ x: bx - ab - nrB, y: mitteY + dy }, { x: bx + bb + ab, y: mitteY + dy });
    }
    for (let s = 1; s <= 4; s++) {
      for (const dy of [0, -6, 6, -12, 12]) {
        kandidaten.push({ x: bx - ab - nrB - s * (nrB + 3), y: mitteY + dy }, { x: bx + bb + ab + s * (nrB + 3), y: mitteY + dy });
      }
    }
    for (let dx = nrB + 3; dx <= bb - nrB; dx += nrB + 3) {
      kandidaten.push({ x: bx + dx, y: by - ab - nrH }, { x: bx + dx, y: by + bh + ab });
    }
    let best = kandidaten[0]!;
    let bestMalus = Number.POSITIVE_INFINITY;
    for (let i = 0; i < kandidaten.length; i++) {
      const k = kandidaten[i]!;
      const r: Recht = { x: k.x, y: k.y, b: nrB, h: nrH };
      const rRand: Recht = { x: k.x - 2, y: k.y - 2, b: nrB + 4, h: nrH + 4 };
      const ausserhalb = Math.max(0, 1 - k.x) + Math.max(0, 1 - k.y) + Math.max(0, k.x + nrB - (blatt.breite - 1)) + Math.max(0, k.y + nrH - (blatt.hoehe - 1));
      const malus =
        (ausserhalb > 0 ? 1e8 + ausserhalb * 1e4 : 0) +
        schnittSumme(rRand, belegt) * 1e6 +
        schnittSumme(r, textRechte) * 1e5 +
        schnittSumme(r, boxRechte) * 1e4 +
        i * 0.1;
      if (malus < bestMalus) {
        bestMalus = malus;
        best = k;
        if (malus < 1) break;
      }
    }
    belegt.push({ x: best.x, y: best.y, b: nrB, h: nrH });
    lagen[f.nr] = { x: Math.round(best.x * 10) / 10, y: Math.round(best.y * 10) / 10 };
  }
  return lagen;
}
