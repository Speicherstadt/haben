/** Höchstlänge des Namens eines Passkeys: für den Hook in server/auth.ts und das Formular in der Karte Passkeys (#2301) */
export const PASSKEY_NAME_MAX = 60;

/**
 * Fehler im Namen eines Passkeys als Satz, oder null. Gezählt wird getrimmt, wie Better Auth speichert, und in UTF-16-Einheiten
 * wie `maxLength` am Feld. Kein String (fehlt, Zahl, Liste) zählt wie leer.
 */
export function passkeyNameError(name: unknown): string | null {
  const trimmed = typeof name === "string" ? name.trim() : "";
  // Nur unsichtbare Zeichen (Leerraum, Formatzeichen wie U+200B) gälten sonst als Name und stünden als leere Zeile da
  if (trimmed.replace(/[\p{Z}\p{Cf}\s]/gu, "") === "") return "Gib dem Passkey einen Namen.";
  // Steuerzeichen, darunter NUL, das Postgres in text ablehnt (sonst 503 statt einer Meldung)
  if (/\p{Cc}/u.test(trimmed)) return "Der Name darf keine Steuerzeichen enthalten.";
  if (trimmed.length > PASSKEY_NAME_MAX) return `Der Name hat höchstens ${PASSKEY_NAME_MAX} Zeichen.`;
  return null;
}

// Reihenfolge zählt: Edge, Opera und Samsung Internet nennen auch „Chrome“, Chrome nennt auch „Safari“. „HeadlessChrome“
// (Playwright, Tests) zählt als Chrome, daher dort ohne Wortgrenze.
const BROWSERS: readonly [RegExp, string][] = [
  [/\bEdg(?:e|A|iOS)?\//, "Edge"],
  [/\bOPR\/|\bOPT\//, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\bFirefox\/|\bFxiOS\//, "Firefox"],
  [/Chrome\/|\bCriOS\//, "Chrome"],
  [/\bVersion\/[\d.]+.*\bSafari\//, "Safari"],
];

// iPhone und iPad nennen „like Mac OS X“, Android nennt „Linux“: die genaueren zuerst. iPadOS meldet sich als Mac.
const SYSTEMS: readonly [RegExp, string][] = [
  [/\biPhone\b/, "iPhone"],
  [/\biPad\b/, "iPad"],
  [/\bAndroid\b/, "Android"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bWindows\b/, "Windows"],
  [/\bMacintosh\b/, "Mac"],
  [/\bLinux\b/, "Linux"],
];

const first = (list: readonly [RegExp, string][], userAgent: string) => list.find(([pattern]) => pattern.test(userAgent))?.[1];

/**
 * Vorschlag für den Namen eines neuen Passkeys aus dem User-Agent, etwa „Safari auf iPhone“; ohne Browser nur das System,
 * ohne beides „Passkey“. Nur ein Vorschlag zum Wiedererkennen: Der Passkey selbst kann über die Geräte des Kontos wandern.
 */
export function suggestPasskeyName(userAgent: string | undefined = globalThis.navigator?.userAgent): string {
  const browser = first(BROWSERS, userAgent ?? "");
  const system = first(SYSTEMS, userAgent ?? "");
  if (browser && system) return `${browser} auf ${system}`;
  return browser ?? system ?? "Passkey";
}
