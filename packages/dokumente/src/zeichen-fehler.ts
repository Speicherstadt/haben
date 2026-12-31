/*
 * Ein Zeichen, das keine Schrift setzt (#4573): PDF/A verlangt für jedes eine Glyphe, und Typst nennt beim Schreiben des PDF nur
 * das Zeichen. Haben sucht dazu den Text aus den Daten der Vorlage, damit man ihn findet und ändert. Ohne Node-Module, damit
 * start.ts nicht schon mit dieser Datei den Compiler lädt.
 */

/** Für den Nutzer bestimmt: nennt Zeichen, Text und Stelle */
export class ZeichenFehler extends Error {}

/** So meldet Typst eine fehlende Glyphe; Unsichtbares und nicht Vergebenes steht darin als \u{…} (Debug-Ausgabe von Rust) */
const GLYPHE_FEHLT = /the text `([^`]{1,200})` could not be displayed/gu;
const RUST_ZEICHEN = /\\+u\{(10[0-9a-f]{4}|[0-9a-f]{1,5})\}/giu;

const segmenter = new Intl.Segmenter("de", { granularity: "grapheme" });
/** Zerlegt in Zeichen, wie man sie sieht: ein Emoji aus mehreren zählt einmal */
const sichtbare = (text: string): string[] => [...segmenter.segment(text)].map(({ segment }) => segment);

/**
 * Das erste Zeichen, für das Typst keine Glyphe fand; undefined bei jedem anderen Fehler. Typst nennt 3️⃣ in Teilen, zuerst die Ziffer,
 * und die stünde auch in einer Hausnummer. Deshalb zählt das erste sichtbare Zeichen aus allen Teilen.
 */
export function fehlendesZeichen(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  const teile = [...error.message.matchAll(GLYPHE_FEHLT)].map(([, text]) =>
    text!.replace(/^\\*"|\\*"$/gu, "").replace(RUST_ZEICHEN, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16))),
  );
  return sichtbare(teile.join(""))[0];
}

export const codepunkte = (text: string): string[] => [...text].map((zeichen) => `U+${zeichen.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`);

/** „東“ (U+6771), ein unsichtbares nur als U+200D */
export function zeichenName(zeichen: string): string {
  const codes = codepunkte(zeichen).join(" ");
  return /^[\p{C}\p{Z}]/u.test(zeichen) ? codes : `„${zeichen}“ (${codes})`;
}

/** Felder eines Briefs (Feldvertrag, layout-schema.ts), benannt wie im Formular. Haben sucht zuerst darin: Sie lassen sich ändern */
const BRIEFFELDER: Record<string, string> = {
  recipient: "Anschrift des Empfängers",
  intro: "Kopftext",
  lines: "Positionen",
  note: "Fußtext",
  plan: "Zahlungsplan",
  closing: "Schluss",
  meta: "Angaben neben der Anschrift",
  author: "Firmenname",
  authorAddition: "Namenszusatz",
  senderLine: "Absender",
  footer: "Fußzeile",
};

/** Nur Briefe folgen dem Feldvertrag, und nur Mahnungen haben einen Schluss; auf anderen Blättern kann ein gleicher Name etwas anderes heißen */
function bekannteFelder(daten: object): Record<string, string> {
  if (!("senderLine" in daten)) return { author: BRIEFFELDER.author! };
  return "closing" in daten ? { ...BRIEFFELDER, intro: "Einleitung" } : BRIEFFELDER;
}

interface Fundstelle {
  text: string;
  stelle: string | undefined;
}

/** Der erste Text mit dem Zeichen, auch in Listen und Objekten; die Stelle nennt die Position oder Beschriftung darum, nie den Text selbst */
function fundstelle(wert: unknown, zeichen: string, stelle?: string): Fundstelle | undefined {
  if (typeof wert === "string") return wert.includes(zeichen) ? { text: wert, stelle } : undefined;
  if (wert === null || typeof wert !== "object") return undefined;
  const { pos, label } = wert as { pos?: unknown; label?: unknown };
  const beschriftung = typeof label === "string" && label ? label : stelle;
  const hier = typeof pos === "string" && pos ? `Position ${pos}` : beschriftung;
  for (const inhalt of Object.values(wert)) {
    const fund = fundstelle(inhalt, zeichen, inhalt === hier ? stelle : hier);
    if (fund) return fund;
  }
  return undefined;
}

function inDaten(daten: unknown, zeichen: string): Fundstelle | undefined {
  if (daten === null || typeof daten !== "object") return undefined;
  // Den Titel setzt Haben aus Firma, Person oder Nummer zusammen; dort steht das Zeichen, das sich ändern lässt
  const { docTitle, ...blatt } = daten as Record<string, unknown>;
  for (const [feld, name] of Object.entries(bekannteFelder(daten))) {
    const fund = fundstelle(blatt[feld], zeichen, name);
    if (fund) return fund;
  }
  return fundstelle(blatt, zeichen) ?? fundstelle(docTitle, zeichen);
}

/** So viele Zeichen vor und nach der Stelle zeigt die Meldung */
const UMGEBUNG = 25;

/** Das ganze Zeichen, wie man es sieht (ein Emoji aus mehreren), und der Text darum in einer Zeile */
function ausschnitt(text: string, zeichen: string): { ganz: string; auszug: string } {
  const teile = sichtbare(text);
  const stelle = teile.findIndex((teil) => teil.includes(zeichen));
  // Aneinandergereihte Flaggen: Fehlt nicht die erste, liegen die Grenzen im Text anders
  if (stelle < 0) return { ganz: zeichen, auszug: zeichen };
  const [von, bis] = [Math.max(0, stelle - UMGEBUNG), stelle + UMGEBUNG + 1];
  const mitte = teile.slice(von, bis).join("").replace(/\s+/gu, " ").trim();
  return { ganz: teile[stelle]!, auszug: `${von > 0 ? "…" : ""}${mitte}${bis < teile.length ? "…" : ""}` };
}

/** Der Fehler von Typst als Meldung für den Nutzer, wenn eine Glyphe fehlt; daten sind die der Vorlage. Sonst undefined */
export function zeichenFehler(error: unknown, daten: unknown): ZeichenFehler | undefined {
  const zeichen = fehlendesZeichen(error);
  if (zeichen === undefined) return undefined;
  const nicht = (name: string, abhilfe: string) => new ZeichenFehler(`Haben kann das Zeichen ${zeichenName(name)} nicht drucken. ${abhilfe}`, { cause: error });
  const fund = inDaten(daten, zeichen);
  if (!fund) return nicht(zeichen, "Bitte ändere es im Beleg, am Kontakt oder im eigenen Layout.");
  const { ganz, auszug } = ausschnitt(fund.text, zeichen);
  return nicht(ganz, `Es steht in „${auszug}“${fund.stelle ? ` (${fund.stelle})` : ""}. Bitte ändere es dort.`);
}
