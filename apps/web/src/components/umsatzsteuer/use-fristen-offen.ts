import { useState } from "react";

/**
 * Ob „Fristen und Zeitraum ändern“ offen steht. Ist dort etwas zu beheben (`noetig`), klappt der Bereich von selbst auf und
 * bleibt offen, bis man ihn zuklappt: Mit dem Speichern ist es behoben, die Meldung dazu steht aber im Bereich.
 */
export function useFristenOffen(noetig: boolean): [offen: boolean, setOffen: (offen: boolean) => void] {
  const [gewaehlt, setGewaehlt] = useState<boolean | null>(null);
  if (noetig && gewaehlt === null) setGewaehlt(true);
  return [gewaehlt ?? noetig, setGewaehlt];
}
