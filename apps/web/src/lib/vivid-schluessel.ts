/** Was am eingetippten API-Schlüssel nicht stimmt, bevor Haben Vivid fragt. Vivid: „Send the key … exactly as issued, with nothing in front of it“ */
export function vividSchluesselFehler(eingabe: string): string | null {
  const schluessel = eingabe.trim();
  if (!schluessel) return "Der API-Schlüssel fehlt.";
  return /\s/.test(schluessel) ? "Trag den API-Schlüssel ohne „Bearer“ und ohne Leerzeichen ein." : null;
}
