import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { feldfehlerAdapter } from "./lib/feldfehler.ts";
import { ssoFetch } from "./lib/sso-erneuerung.ts";
import { teilUploadMiddleware } from "./lib/teil-upload.ts";
import { bodyLimitMiddleware } from "./server/body-limit.ts";
import { csrfOptions } from "./server/csrf.ts";
import { withCacheControl, withFrameAncestors, withPermissionsPolicy, withRobotsTag } from "./server/security-headers.ts";

/** Läuft für jede Anfrage, Seiten wie API */
const securityHeaders = createMiddleware().server(async ({ next, request }) => {
  const result = await next();
  const response = withFrameAncestors(result.response, new URL(request.url).pathname);
  return { ...result, response: withRobotsTag(withCacheControl(withPermissionsPolicy(response))) };
});

export const startInstance = createStart(() => ({
  requestMiddleware: [bodyLimitMiddleware, createCsrfMiddleware(csrfOptions), securityHeaders],
  // Vor jeder Server Function: große Dateien in Teilen statt in einer Anfrage (#1301)
  functionMiddleware: [teilUploadMiddleware],
  serializationAdapters: [feldfehlerAdapter],
  serverFns: { fetch: ssoFetch },
}));
