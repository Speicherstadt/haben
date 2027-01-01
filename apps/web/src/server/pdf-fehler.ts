import { createMiddleware } from "@tanstack/react-start";

/**
 * Setzt eine Route ein PDF beim Abruf (Entwurf, Kassenbuch, Lohnkonto …) und endet der Render-Prozess dabei oder fehlt den
 * Schriften ein Zeichen (#4573), antwortet sie mit der Meldung aus satz.ts statt mit einem internen Fehler. Das gilt hier für
 * alle Routen auf einmal. Die Warnung im Log schreibt satz.ts. Die Meldung zu einem Zeichen zitiert Text aus dem Beleg,
 * deshalb nosniff wie bei Dateien (file-response.ts).
 */
export const pdfFehlerMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    // Der Import steht im Server-Teil, weil start.ts auch im Browser-Bundle läuft (body-limit.ts)
    const { RenderProcessError, ZeichenFehler } = await import("@haben/dokumente");
    if (!(error instanceof RenderProcessError || error instanceof ZeichenFehler)) throw error;
    return new Response(error.message, {
      status: 422,
      headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" },
    });
  }
});
