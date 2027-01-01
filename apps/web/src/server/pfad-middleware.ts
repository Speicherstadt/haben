import { defineHandler } from "nitro/h3";

/**
 * Globale Middleware von Nitro (vite.config.ts), vor allem anderen: weist Pfade mit einer langen Folge aus „/“ ab. Der Router
 * (`trimPathRight` in @tanstack/router-core 1.170) und Better Auth (`normalizePathname`, 1.7) schneiden Schrägstriche am Ende
 * mit `/\/+$/` ab, und das braucht je Folge quadratisch viel Zeit. Kürzere Folgen gehen wie bisher weiter, etwa „//“ aus einer
 * falsch zusammengesetzten Adresse. `new URL` macht aus „\“ und „/./“ Schrägstriche, wie später der Router.
 */
export default defineHandler((event) => {
  if (new URL(event.req.url).pathname.includes("/".repeat(10))) return new Response(null, { status: 404 });
});
