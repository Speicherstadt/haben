/**
 * Im Nacht- und Release-Workflow (ci-voll.yml, E2E_NACHT=1) laufen alle Kombinationen aus Gerät und Darstellung, in
 * Pull Requests nur eine Auswahl, in der jedes Gerät und jede Darstellung vorkommt.
 */
export const NACHT = process.env.E2E_NACHT === "1";

/** Alle Kombinationen in der Nacht, sonst nur die, auf die `imPr` zutrifft */
export const kombinationen = <T>(alle: readonly T[], imPr: (kombination: T) => boolean): readonly T[] => (NACHT ? alle : alle.filter(imPr));
