import { z } from "zod";
import { type LayoutOption, type LayoutWahl, LOGO_STELLEN, MAX_LAYOUT_OPTIONEN } from "./layout-katalog.ts";
import type { LogoPosition } from "./letterhead-design.ts";

/*
 * Was ein eigenes Layout über sich selbst sagt (#1472): an welchen Stellen es das Logo setzen kann und welche Optionen es
 * anbietet, als Metadaten mit dem Label <haben-layout>. Es gelten die Regeln des Katalogs der eingebauten Layouts
 * (layout-katalog.ts). Geprüft ist nur die Form; ob sich das Layout daran hält, prüft Haben nicht.
 */

/** Label der Metadaten im Quelltext */
export const LAYOUT_ANGABE_LABEL = "<haben-layout>";

export type LayoutAngabe = LayoutWahl;

/** Die Werte stehen als Knöpfe in einer Zeile, auch am Handy (DESIGN.md, Segmented); mehr nennt auch kein eingebautes Layout */
export const MAX_OPTION_WERTE = 3;
export const MAX_WERT_NAME = 24;
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** Typst macht aus („links“) ohne Komma am Ende keine Liste, sondern den Wert selbst; er zählt als Liste mit einem Eintrag */
const liste = <T extends z.ZodType>(eintrag: T, max: number, zuViele: string) =>
  z.preprocess(
    (wert) => (wert === undefined || Array.isArray(wert) ? wert : [wert]),
    z.array(eintrag, "Hier fehlt eine Liste.").min(1, "Die Liste ist leer; lass die Angabe sonst weg.").max(max, zuViele),
  );

/** Nur die genannten Felder; ein Tippfehler fiele sonst nicht auf */
const felder = <T extends z.ZodRawShape>(shape: T) =>
  z.strictObject(shape, {
    error: (issue) =>
      issue.code === "unrecognized_keys"
        ? `Unbekannt: ${(issue.keys as string[]).join(", ")}. Möglich sind ${Object.keys(shape).join(", ")}.`
        : `Hier fehlen die Angaben ${Object.keys(shape).join(", ")}.`,
  });

const id = z
  .string("Hier fehlt eine ID als Text.")
  .regex(ID, "Eine ID hat 1 bis 64 Zeichen: a bis z, Ziffern, „-“ und „_“, klein geschrieben, vorn ein Buchstabe oder eine Ziffer.");
const name = (max: number) =>
  z.string("Hier fehlt ein Name als Text.").trim().min(1, "Der Name ist leer.").max(max, `Dieser Name hat höchstens ${max} Zeichen.`);
const stellen = liste(z.enum(LOGO_STELLEN, "Eine Stelle des Logos ist „links“, „mitte“ oder „rechts“."), 3, "Es gibt nur drei Stellen für das Logo.");
const zuVieleWerte = `Eine Option hat höchstens ${MAX_OPTION_WERTE} Werte.`;

const wertSchema = felder({
  id,
  name: name(MAX_WERT_NAME),
  wenn: z.record(id, liste(id, MAX_OPTION_WERTE, zuVieleWerte), "„wenn“ nennt je Option die erlaubten Werte.").optional(),
  logo: stellen.optional(),
});
const optionSchema = felder({ id, name: name(40), werte: liste(wertSchema, MAX_OPTION_WERTE, zuVieleWerte) });

const doppelte = (ids: readonly string[]) => ids.filter((eine, i) => ids.indexOf(eine) !== i);

/** Eindeutige IDs, und ein Wert hängt nur von Optionen davor ab: so gibt es keinen Kreis */
function regelverstoesse(optionen: readonly LayoutOption[]): string[] {
  const doppelteWerte = optionen.flatMap((option) =>
    doppelte(option.werte.map((wert) => wert.id)).map((wert) => `In der Option „${option.id}“ gibt es den Wert „${wert}“ doppelt.`),
  );
  const abhaengig = optionen.flatMap((option, i) =>
    option.werte.flatMap((wert) =>
      Object.entries(wert.wenn ?? {}).flatMap(([andere, erlaubt]) => {
        const quelle = optionen.slice(0, i).find((davor) => davor.id === andere);
        if (!quelle) return [`Der Wert „${wert.id}“ der Option „${option.id}“ hängt von „${andere}“ ab; möglich sind nur Optionen davor.`];
        return erlaubt.filter((e) => !quelle.werte.some((w) => w.id === e)).map((e) => `Die Option „${andere}“ hat keinen Wert „${e}“.`);
      }),
    ),
  );
  return [...doppelte(optionen.map((option) => option.id)).map((option) => `Die Option „${option}“ gibt es doppelt.`), ...doppelteWerte, ...abhaengig];
}

const angabeSchema = felder({
  logo: stellen.optional(),
  optionen: liste(optionSchema, MAX_LAYOUT_OPTIONEN, `Ein Layout hat höchstens ${MAX_LAYOUT_OPTIONEN} Optionen.`).optional(),
});

/** „optionen[0].werte[1].id“, gezählt wie in Typst ab 0 */
const pfadText = (pfad: readonly PropertyKey[]) =>
  pfad.map((teil, i) => (typeof teil === "number" ? `[${teil}]` : `${i > 0 ? "." : ""}${String(teil)}`)).join("");

/** Die Meldung trägt Schlüssel aus dem Layout; sie bleibt lesbar, auch wenn die beliebig lang sind */
const gekuerzt = (saetze: readonly string[]) => {
  const text = saetze.join(" ");
  return text.length > 500 ? `${text.slice(0, 500)}…` : text;
};

/** Prüft die Angabe aus dem Layout; fehler nennt die ersten Verstöße, sonst ist angabe vollständig */
export function layoutAngabe(roh: unknown): { angabe: LayoutAngabe } | { fehler: string } {
  const gelesen = angabeSchema.safeParse(roh);
  if (!gelesen.success) {
    const fehler = gelesen.error.issues.slice(0, 3).map(({ path, message }) => (path.length > 0 ? `${pfadText(path)}: ${message}` : message));
    return { fehler: gekuerzt(fehler) };
  }
  const { logo, optionen = [] } = gelesen.data;
  const verstoesse = regelverstoesse(optionen);
  return verstoesse.length > 0 ? { fehler: gekuerzt(verstoesse.slice(0, 3)) } : { angabe: { ...(logo ? { logo } : {}), optionen } };
}

/** „links oder rechts“ */
const oder = (teile: readonly string[]) => (teile.length < 2 ? (teile[0] ?? "") : `${teile.slice(0, -1).join(", ")} oder ${teile.at(-1)}`);
const STELLE_NAME: Record<LogoPosition, string> = { links: "„Links“", mitte: "„Mitte“", rechts: "„Rechts“" };
const STELLE_ORT: Record<LogoPosition, string> = { links: "links", mitte: "mittig", rechts: "rechts" };

/** Hinweis an der Stelle des Logos, wenn ein eigenes Layout nicht jede kennt; null, wenn alle gehen */
export function logoStellenHinweis(layout: string, erlaubt: readonly LogoPosition[]): string | null {
  const ohne = LOGO_STELLEN.filter((stelle) => !erlaubt.includes(stelle));
  const [erste] = erlaubt;
  if (ohne.length === 0 || !erste) return null;
  const orte = LOGO_STELLEN.filter((stelle) => erlaubt.includes(stelle)).map((stelle) => STELLE_ORT[stelle]);
  const gespeichert = oder(ohne.map((stelle) => STELLE_NAME[stelle]));
  return `Das Layout „${layout}“ setzt das Logo nur ${oder(orte)}. Ist ${gespeichert} gespeichert, steht es dort ${STELLE_ORT[erste]}.`;
}
