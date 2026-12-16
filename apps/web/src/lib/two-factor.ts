import { bekannterAuthFehler } from "./auth-fehler.ts";

export function checkTwoFactorError(error: { code?: string; status?: number } | null) {
  if (error) throw new Error(bekannterAuthFehler(error) ?? "Die Aktion ist fehlgeschlagen. Bitte erneut anmelden.");
}
