/*
 * Zeilen des Formulars „Kein Lohn in Haben“ (#2100) und ihre Fehler je Feld, mit denselben Regeln wie lohnVermerkeSchema
 * auf dem Server: Ende nicht vor dem Beginn, keine Überschneidung. Ein Zeitraum ohne Ende läuft bis auf Weiteres.
 */

/** Wie LohnVermerk in db/schema.ts */
export type Vermerk = { von: string; bis: string | null; grund: "extern" | "ruhend" };

export type VermerkZeile = { von: string; bis: string; offen: boolean; grund: Vermerk["grund"] };

export const HOECHSTZAHL_VERMERKE = 50;

export const zeileAusVermerk = (v: Vermerk): VermerkZeile => ({ von: v.von, bis: v.bis ?? "", offen: v.bis === null, grund: v.grund });

export const vermerkAusZeile = (z: VermerkZeile): Vermerk => ({ von: z.von, bis: z.offen ? null : z.bis, grund: z.grund });

export function lohnVermerkeFehler(zeilen: readonly VermerkZeile[]): Record<string, string | null> {
  const fehler: Record<string, string | null> = {};
  zeilen.forEach((z, i) => {
    fehler[`${i}.von`] = z.von === "" ? "Von fehlt." : null;
    fehler[`${i}.bis`] = z.offen ? null : z.bis === "" ? "Bis fehlt." : z.von && z.bis < z.von ? "Bis darf nicht vor dem Beginn liegen." : null;
  });
  // Überschneidung erst, wenn jede Zeile für sich stimmt; gemeldet am Beginn des späteren Zeitraums
  if (Object.values(fehler).every((f) => f === null)) {
    const geordnet = zeilen.map((z, i) => ({ ...z, i })).toSorted((a, b) => a.von.localeCompare(b.von));
    geordnet.forEach((z, j) => {
      const vorher = geordnet[j - 1];
      if (vorher && (vorher.offen || vorher.bis >= z.von)) fehler[`${z.i}.von`] = `Zeitraum ${z.i + 1} überschneidet sich mit Zeitraum ${vorher.i + 1}.`;
    });
  }
  return fehler;
}
