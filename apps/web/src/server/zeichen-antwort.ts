import { ZeichenFehler } from "@haben/dokumente/zeichen-fehler";
import { createMiddleware } from "@tanstack/react-start";

/**
 * Viele Dateien setzt Haben erst beim Abruf (Entwürfe, BWA, Übersicht offener Rechnungen). Scheitert das an einem Zeichen, das
 * keine Schrift setzt (#4573), sagt die Antwort welches, für jede Route an einer Stelle. Status 409 wie bei anderen Angaben, die einem
 * PDF fehlen.
 */
export const zeichenMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (!(error instanceof ZeichenFehler)) throw error;
    return new Response(error.message, {
      status: 409,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  }
});
