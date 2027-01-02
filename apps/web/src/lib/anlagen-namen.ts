/**
 * Namen von Anlagen für Meldungen und Rückfragen: in Anführungszeichen, ohne Komma verbunden, denn Namen enthalten selbst Kommas
 * („Anhänger 3,5 t“); ab drei Namen trennt ein Semikolon, vor dem letzten steht „und“ (#3466)
 */
export function anlagenNamen(liste: readonly string[]): string {
  const zitiert = liste.map((name) => `„${name}“`);
  return zitiert.length <= 2 ? zitiert.join(" und ") : `${zitiert.slice(0, -1).join("; ")} und ${zitiert.at(-1)}`;
}
