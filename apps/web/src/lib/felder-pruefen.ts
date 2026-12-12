import type { FormEvent } from "react";
import { flushSync } from "react-dom";

/** Was der Browser an Regeln kennt: Eingabe, Auswahl, Textbereich */
type Eingabe = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

// Punkte erst ab fünf Stellen: „2020“ als Jahr, „10.000“ als Betrag
const zahl = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 20, useGrouping: "min2" });

/** Was `eingabeFehler` von einem Feld liest; Eingabe, Auswahl und Textbereich bringen es mit */
export interface FeldRegeln {
  validity: Partial<ValidityState>;
  type: string;
  pattern?: string;
  min?: string;
  max?: string;
  step?: string;
  minLength?: number;
  maxLength?: number;
}

/**
 * Die Meldung am Feld für eine Regel, die sonst der Browser in seiner Blase meldete (`required`, `type="email"`, `pattern`,
 * `min`, `max`, `step`, `minLength`), im Stil der übrigen Meldungen: der Name über dem Feld und was fehlt oder nicht stimmt
 * (DESIGN.md, Gesperrte Knöpfe). null, wenn die Angabe stimmt oder das Feld seinen Fehler selbst zeigt (`setCustomValidity`,
 * etwa `DatumFeld` mit einem Text, der kein Datum ist).
 */
export function eingabeFehler(feld: FeldRegeln, name: string): string | null {
  const regel = feld.validity;
  if (regel.valid || regel.customError) return null;
  if (regel.valueMissing) return feld.type === "checkbox" ? `${name} muss angehakt sein.` : `${name} fehlt.`;
  if (regel.badInput) return `${name} muss eine Zahl sein.`;
  if (regel.tooShort) return `${name} muss mindestens ${zahl.format(feld.minLength ?? 0)} Zeichen lang sein.`;
  if (regel.tooLong) return `${name} darf höchstens ${zahl.format(feld.maxLength ?? 0)} Zeichen lang sein.`;
  const ziffern = /^\[0-9\]\{(\d+)\}$/.exec(feld.pattern ?? "");
  if (regel.patternMismatch && ziffern) return `${name} muss ${ziffern[1]} Ziffern haben.`;
  if (regel.rangeUnderflow)
    return Number(feld.min) === 0 ? `${name} darf nicht negativ sein.` : `${name} muss mindestens ${zahl.format(Number(feld.min))} sein.`;
  if (regel.rangeOverflow) return `${name} darf höchstens ${zahl.format(Number(feld.max))} sein.`;
  if (regel.stepMismatch) {
    const stellen = (feld.step?.split(".")[1] ?? "").length;
    return stellen === 0 ? `${name} muss eine ganze Zahl sein.` : `${name} darf höchstens ${stellen} Nachkommastellen haben.`;
  }
  return `${name} ist ungültig.`;
}

/**
 * Prüft beim Absenden die Regeln an den Feldern, die mit `noValidate` nicht mehr der Browser prüft: Jedes Feld löst
 * `invalid` aus, `Field` zeigt daraufhin seine Meldung aus `eingabeFehler` (sofort gerendert, damit `aria-invalid` steht),
 * und der Fokus geht aufs erste Feld mit Fehler; der Screenreader liest die Meldung dabei über `aria-describedby`.
 * true, wenn alles stimmt.
 */
export function felderPruefen(bereich: HTMLElement): boolean {
  const felder = [...bereich.querySelectorAll<Eingabe>("input, select, textarea")].filter((feld) => feld.willValidate);
  const ungueltig: Eingabe[] = [];
  flushSync(() => {
    for (const feld of felder) if (!feld.checkValidity()) ungueltig.push(feld);
  });
  if (ungueltig.length === 0) return true;
  // Das sichtbare Feld trägt aria-invalid, auch wenn die Regel an einem versteckten hängt (FilePicker, Combobox)
  const ziel = bereich.querySelector<HTMLElement>('[aria-invalid="true"]') ?? ungueltig[0]!;
  ziel.focus();
  // Klappt ein EinklappAbschnitt gerade erst auf, nimmt ein Feld darin den Fokus erst im nächsten Bild an
  if (document.activeElement !== ziel) requestAnimationFrame(() => ziel.focus());
  return false;
}

/**
 * Für `onSubmit` eines Formulars mit `noValidate`: erst `felderPruefen`, dann der eigentliche Handler, nur wenn alles stimmt.
 * So kommt die Meldung ans Feld statt in die Blase des Browsers (englisch, am Handy schlecht lesbar). Ohne Handler schickt
 * der Browser das Formular danach selbst ab (`method="get"` mit `action`).
 */
export function nachPruefung(absenden?: (event: FormEvent<HTMLFormElement>) => unknown) {
  return (event: FormEvent<HTMLFormElement>) => {
    if (felderPruefen(event.currentTarget)) return absenden?.(event);
    event.preventDefault();
    return undefined;
  };
}
