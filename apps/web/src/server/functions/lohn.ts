import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import {
  abrechnen,
  abrechnenSchema,
  bucheExterneAbrechnung,
  employeeSchema,
  entwurfLoeschen,
  entwurfNeuBerechnen,
  entwurfSchema,
  externeAbrechnungen,
  externStornoSchema,
  festschreiben,
  festschreibenSchema,
  getEmployee,
  listEmployees,
  lohnVermerkeSchema,
  monatsuebersicht,
  nachbuchen,
  saveEmployee,
  saveLohnVermerke,
  stornieren,
  stornoSchema,
  storniereExterneAbrechnung,
} from "../modules/lohn/index.ts";
import { UserError } from "../errors.ts";
import { MAX_DOCUMENT_SIZE } from "../grenzen.ts";
import { today } from "../today.ts";
import { detailId } from "./schemas.ts";

const monatSchema = z.object({ year: z.number().int().min(2000).max(2100), month: z.number().int().min(1).max(12) });

/** Monat mit Abrechnungen je Mitarbeiter und die Liste der Mitarbeiter */
export const getLohn = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(monatSchema)
  .handler(async ({ data }) => {
    const [monat, employees] = await Promise.all([monatsuebersicht(data.year, data.month), listEmployees()]);
    return {
      monat,
      employees: employees.map((e) => ({
        id: e.id,
        personalnummer: e.personalnummer,
        name: `${e.vorname} ${e.nachname}`,
        art: e.art,
        monatsgehalt: e.monatsgehalt,
        eintritt: e.eintritt,
        austritt: e.austritt,
      })),
      today: today(),
    };
  });

export const getMitarbeiter = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(detailId)
  .handler(async ({ data }) => {
    const e = await getEmployee(data);
    return e ? { ...e, createdAt: undefined, updatedAt: undefined, extern: await externeAbrechnungen(e.id) } : null;
  });

/** Abrechnung des Lohnbüros buchen (#2159): Beträge als JSON im Feld „daten“, die Abrechnung als Datei */
export const bucheExterneAbrechnungFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new UserError("FormData erwartet");
    const datei = data.get("datei");
    if (!(datei instanceof File) || datei.size === 0) throw new UserError("Die Abrechnung als PDF oder Bild fehlt.");
    if (datei.size > MAX_DOCUMENT_SIZE) throw new UserError("Die Datei der Abrechnung ist größer als 20 MB.");
    const roh = data.get("daten");
    if (typeof roh !== "string") throw new UserError("Die Angaben zur Abrechnung fehlen.");
    try {
      // Die Beträge prüft das Modul (externeAbrechnungSchema)
      return { daten: JSON.parse(roh) as Parameters<typeof bucheExterneAbrechnung>[1], datei };
    } catch {
      throw new UserError("Die Angaben zur Abrechnung sind kein gültiges JSON.");
    }
  })
  .handler(async ({ data, context }) => {
    const bytes = new Uint8Array(await data.datei.arrayBuffer());
    return { id: await bucheExterneAbrechnung(context.user.id, data.daten, { bytes, filename: data.datei.name }) };
  });

export const storniereExterneAbrechnungFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(externStornoSchema)
  .handler(async ({ data, context }) => {
    await storniereExterneAbrechnung(context.user.id, data, today());
    return { ok: true };
  });

export const saveMitarbeiterFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid().nullable(), data: employeeSchema }))
  .handler(async ({ data, context }) => ({ id: await saveEmployee(context.user.id, data.id, data.data) }));

/** Zeiträume „kein Lohn in Haben“ eines Mitarbeiters (#2100) */
export const saveLohnVermerkeFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), vermerke: lohnVermerkeSchema }))
  .handler(async ({ data, context }) => {
    await saveLohnVermerke(context.user.id, data.id, data.vermerke);
    return { ok: true };
  });

export const abrechnenFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(abrechnenSchema)
  .handler(({ data, context }) => abrechnen(context.user.id, data));

export const entwurfNeuBerechnenFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(entwurfSchema)
  .handler(async ({ data, context }) => {
    await entwurfNeuBerechnen(context.user.id, data);
    return { ok: true };
  });

export const entwurfLoeschenFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    await entwurfLoeschen(context.user.id, data);
    return { ok: true };
  });

export const festschreibenFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(festschreibenSchema)
  .handler(async ({ data, context }) => {
    await festschreiben(context.user.id, data, today());
    return { ok: true };
  });

export const stornierenFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(stornoSchema)
  .handler(({ data, context }) => stornieren(context.user.id, data, today()));

/** Bucht eine Abrechnung, die vor der Lohnbuchung festgeschrieben wurde */
export const nachbuchenFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    await nachbuchen(context.user.id, data);
    return { ok: true };
  });
