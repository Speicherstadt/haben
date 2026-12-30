import { datumDeutsch, germanDay, parseOrigin } from "@haben/core";
import { z } from "zod";
import { dateiNeuLesen, type Gelesen } from "./firmenliste.ts";

/*
 * Überfällige Rechnungen und nächste Frist je Firma (#4220) aus PORTAL_ANSTEHEND_FILE. Die Datei schreibt das
 * Instanzen-Werkzeug (deploy/instanzen, `portal`) oder ein eigenes Skript aus `haben status --json`; das Firmenportal fragt
 * keine Instanz, deshalb hält eine nicht erreichbare die Seite nicht auf. Dieselben Regeln prüft das Werkzeug vor dem
 * Schreiben (portal-anstehend.ts), portal-app.test.ts hält beide zusammen.
 */

/** Ältere Angaben zeigt die Seite nicht: Eine Frist kann erledigt, eine Rechnung bezahlt sein */
const HOECHSTALTER_MS = 86_400_000;

/** Nur diese Felder; was sonst in der Datei steht, etwa ein Betrag, fällt beim Lesen weg */
const angabe = z.object({
  /** Wann die Instanz die Angaben berechnet hat, mit Zeitzone */
  stand: z.iso.datetime({ offset: true }).transform((zeit) => Date.parse(zeit)),
  ueberfaelligeRechnungen: z.int().min(0),
  naechsteFrist: z
    .object({
      name: z
        .string()
        .min(1)
        .max(120)
        .regex(/^[^\p{Cc}\p{Cf}]*$/u),
      tag: z.iso.date(),
    })
    .nullable(),
});
export type Anstehend = z.infer<typeof angabe>;

/** Adresse der Instanz → Angaben */
export type AnstehendStand = ReadonlyMap<string, Anstehend>;

/** undefined bei ungültigem JSON; aus gültigem kommt nie undefined */
function ausJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Ein Fehler nennt Adresse und Feld, nie einen Wert: In der Datei könnte etwas stehen, das nicht ins Log gehört */
export function anstehendPruefen({ text, fehler }: Gelesen): { angaben: AnstehendStand } | { fehler: string } {
  if (fehler) return { fehler };
  const inhalt = ausJson(text);
  if (inhalt === undefined) return { fehler: "kein gültiges JSON" };
  if (typeof inhalt !== "object" || inhalt === null || Array.isArray(inhalt)) return { fehler: "kein Objekt mit einer Angabe je Adresse" };
  const angaben = new Map<string, Anstehend>();
  for (const [schluessel, wert] of Object.entries(inhalt)) {
    const adresse = parseOrigin(schluessel);
    if (!adresse) return { fehler: "ein Eintrag nennt keine gültige Adresse" };
    // So gibt `haben status --json` es aus, solange keine Firma eingerichtet ist
    if (wert === null) continue;
    const ergebnis = angabe.safeParse(wert);
    if (!ergebnis.success) return { fehler: `${adresse}: ${ergebnis.error.issues[0]?.path.join(".") || "Angabe"} fehlt oder ist ungültig` };
    angaben.set(adresse, ergebnis.data);
  }
  return { angaben };
}

/**
 * Die Angaben, die gerade gelten, und `pruefen`, das die Datei neu liest. Fehlt sie oder ist sie fehlerhaft, gelten keine:
 * Anders als bei der Firmenliste kommt niemand deshalb nicht an seine Firma. Der Fehler steht einmal im Log, nicht bei jedem
 * Lesen.
 */
export function anstehendes(pfad: string | undefined, melden: (text: string) => void) {
  // let: wechselt mit jedem Lesen
  let stand: AnstehendStand = new Map();
  // let: der zuletzt gemeldete Fehler
  let gemeldet: string | undefined;
  const pruefen = async () => {
    if (!pfad) return;
    const ergebnis = anstehendPruefen(await dateiNeuLesen(pfad));
    if ("fehler" in ergebnis) {
      stand = new Map();
      if (ergebnis.fehler !== gemeldet) melden(`Firmenportal: ${pfad}: ${ergebnis.fehler}. Rechnungen und Fristen stehen bei keiner Firma.`);
      gemeldet = ergebnis.fehler;
      return;
    }
    stand = ergebnis.angaben;
    if (gemeldet) melden(`Firmenportal: ${pfad} wieder gelesen`);
    gemeldet = undefined;
  };
  return { stand: () => stand, pruefen };
}

/** Eine Zeile unter dem Namen der Firma; `warnung` für Überfälliges */
export interface AnstehendZeile {
  text: string;
  warnung: boolean;
}

const UHRZEIT = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });

/** Was die Kachel zeigt; leer ohne Angaben oder wenn sie älter als einen Tag sind (oder so weit in der Zukunft liegen) */
export function anstehendZeilen(angaben: Anstehend | undefined, jetzt: number): AnstehendZeile[] {
  if (!angaben || Math.abs(jetzt - angaben.stand) > HOECHSTALTER_MS) return [];
  const { stand, ueberfaelligeRechnungen: anzahl, naechsteFrist: frist } = angaben;
  const heute = germanDay(new Date(jetzt));
  const zeilen: AnstehendZeile[] = [];
  if (anzahl > 0) zeilen.push({ text: `${anzahl} ${anzahl === 1 ? "Rechnung" : "Rechnungen"} überfällig`, warnung: true });
  if (frist) {
    // Wie fristUeberfaellig in Haben: Am Tag selbst ist noch rechtzeitig
    const vorbei = frist.tag < heute;
    // Der Tag vorn: Hinter dem Namen stünde er neben dessen Zeitraum („Dezember 2026, 11.01.2027“)
    const tag = datumDeutsch(frist.tag);
    zeilen.push({ text: `${vorbei ? `Frist vom ${tag} überfällig` : `Nächste Frist am ${tag}`}: ${frist.name}`, warnung: vorbei });
  }
  if (zeilen.length === 0) zeilen.push({ text: "Nichts überfällig, keine Frist offen", warnung: false });
  const standTag = germanDay(new Date(stand));
  zeilen.push({ text: `Stand ${standTag === heute ? "" : `${datumDeutsch(standTag)}, `}${UHRZEIT.format(stand)}`, warnung: false });
  return zeilen;
}
