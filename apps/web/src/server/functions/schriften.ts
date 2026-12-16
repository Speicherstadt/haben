import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware } from "../middleware.ts";
import { layoutsNeedingFonts, listFonts, MAX_FONT_BYTES, removeAllFonts, removeFont, saveFont } from "../modules/stammdaten/index.ts";

/** Eigene Schriften für eigene Layouts (#1376) */
export const getFonts = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(() => listFonts());

/** Die Datei kommt als Base64, wie es der Browser liest; ohne Bestätigung der Lizenz kein Hochladen */
export const uploadFont = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ filename: z.string().max(255), base64: z.string().max(Math.ceil((MAX_FONT_BYTES * 4) / 3) + 16), licenseConfirmed: z.boolean() }))
  .handler(({ data, context }) =>
    saveFont(context.user.id, { filename: data.filename, data: new Uint8Array(Buffer.from(data.base64, "base64")), licenseConfirmed: data.licenseConfirmed }),
  );

/** Namen der eigenen Layouts, die eine Familie ohne diese Datei (oder ohne alle) nicht mehr fänden; vor dem Löschen, setzt jedes Layout einmal */
export const getFontUsage = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.union([z.uuid(), z.literal("alle")]))
  .handler(({ data }) => layoutsNeedingFonts(data === "alle" ? "alle" : [data]));

export const deleteAllFonts = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await removeAllFonts(context.user.id);
    return { ok: true };
  });

export const deleteFont = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.uuid())
  .handler(async ({ data, context }) => {
    await removeFont(context.user.id, data);
    return { ok: true };
  });
