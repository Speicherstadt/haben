import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { readMiddleware } from "../middleware.ts";
import { belegERechnung } from "../modules/belege/index.ts";

/** Die E-Rechnung eines Belegs zum Anzeigen (#3902) */
export const getBelegERechnung = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.uuid())
  .handler(async ({ data }) => {
    const ergebnis = await belegERechnung(data);
    if (!ergebnis) throw notFound();
    return ergebnis;
  });
