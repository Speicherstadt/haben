import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { euerYear } from "./annual.ts";
import { gbrGewerbesteuerJahr } from "./gbr-gewerbesteuer.ts";

// Der Bescheid und die Anteile für die Feststellung gehören nicht zur abgegebenen GewSt 1 A.
// Den Rechenstand im Vermerk halten, damit spätere Buchungen weder ihn noch die Archiv-CSV ändern.
const zahl = z.number().int();
const werte = z.object({
  hebesatz: zahl,
  verlustVorjahr: zahl,
  gewinn: zahl,
  sonderergebnis: zahl,
  gruppen: z.array(z.object({ art: z.string(), brutto: zahl, betrag: zahl, ohneSonderverguetungen: zahl.optional() })),
  hinzurechnung: zahl,
  kuerzungen: zahl,
  ertragVorVerlust: zahl,
  verlustabzug: zahl,
  freibetrag: zahl,
  gewerbeertrag: zahl,
  messbetrag: zahl,
  gewst: zahl,
  verlustvortrag: zahl,
});

export type GbrGewstWerte = z.infer<typeof werte>;
type Jahr = Awaited<ReturnType<typeof gbrGewerbesteuerJahr>>;

function werteblatt(jahr: Jahr): GbrGewstWerte | null {
  if (!jahr?.steuer || !jahr.angaben) return null;
  return werte.parse({
    ...jahr.steuer,
    hebesatz: jahr.angaben.hebesatz,
    verlustVorjahr: jahr.angaben.verlustvortrag,
    gruppen: jahr.steuer.hinzurechnungen,
  });
}

export async function aktuelleGbrGewst(year: number) {
  return werteblatt(await gbrGewerbesteuerJahr(year, (await euerYear(year)).gewinn));
}

export async function gbrGewstFesthalten(year: number) {
  const jahr = await gbrGewerbesteuerJahr(year, (await euerYear(year)).gewinn);
  const blatt = werteblatt(jahr);
  if (!blatt || !jahr?.gespeichert) throw new UserError("Speichere zuerst die Angaben zur Gewerbesteuer für dieses Jahr.");
  return { gbrGewerbesteuer: blatt };
}

export async function abgegebeneGbrGewst(year: number) {
  const a = schema.annualSubmissions;
  const [row] = await db
    .select({ figures: a.figures })
    .from(a)
    .where(and(eq(a.year, year), eq(a.form, "gewst"), eq(a.kind, "vermerk"), eq(a.ok, true)));
  const blatt = row?.figures.gbrGewerbesteuer;
  return blatt === undefined ? null : werte.parse(blatt);
}

export async function gbrGewstAnsicht(year: number, gewinn: number) {
  const jahr = await gbrGewerbesteuerJahr(year, gewinn);
  if (!jahr) return null;
  const vorher = await abgegebeneGbrGewst(year);
  // Beide Seiten haben nach der Schema-Prüfung dieselbe Feldreihenfolge, auch nach dem Lesen aus jsonb.
  return { ...jahr, abweichung: vorher !== null && JSON.stringify(vorher) !== JSON.stringify(werteblatt(jahr)) };
}
