/*
 * Zustellberichte (#4222): Kann ein Mailserver eine Mail nicht zustellen, schickt er dem Absender einen maschinenlesbaren Bericht
 * (multipart/report nach RFC 6522) aus drei Teilen: Erklärung für Menschen, Status je Empfänger (RFC 3464) und die ursprüngliche
 * Mail oder ihre Kopfzeilen. Alles hier kommt von außen und lässt sich fälschen: Haben vergleicht damit nur, gespeichert oder
 * angezeigt wird nichts daraus.
 */

export interface DeliveryReport {
  /** Message-ID der ursprünglichen Mail, mit spitzen Klammern */
  messageId: string;
  /** Adressen, die der Bericht als endgültig gescheitert nennt, klein geschrieben */
  failed: string[];
}

/** Nummern der Teile, die RFC 6522, 3 in dieser Reihenfolge vorschreibt */
export const STATUS_PART = "2";
export const ORIGINAL_PART = "3";

/** Umbrochene Kopfzeilen (RFC 5322, 2.2.3) wieder zu einer machen */
const unfold = (text: string) => text.replace(/\r?\n[ \t]/g, " ");

/** Ob eine Mail laut ihrer Kopfzeile Content-Type ein Zustellbericht ist */
export const isDeliveryReport = (header: string): boolean => {
  const type = /^content-type:(.*)$/im.exec(unfold(header))?.[1]?.trim() ?? "";
  return /^multipart\/report\s*;/i.test(type) && /;\s*report-type\s*=\s*"?delivery-status\b/i.test(type);
};

/** Text eines Teils ohne die Transportkodierung, die seine Kopfzeilen nennen (RFC 2045, 6); Kopfzeilen und Status sind ASCII */
export function decodePart(content: Buffer, header: string): string {
  const text = content.toString("latin1");
  const encoding = /^content-transfer-encoding:\s*([\w-]+)/im.exec(unfold(header))?.[1]?.toLowerCase();
  if (encoding === "base64") return Buffer.from(text, "base64").toString("latin1");
  if (encoding !== "quoted-printable") return text;
  return text.replace(/=\r?\n/g, "").replace(/=([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}

/** Kopfzeilen eines Blocks, Namen klein geschrieben; von einer mehrfachen gilt die erste */
function fieldsOf(block: string): Map<string, string> {
  const entries = block.split(/\r?\n/).flatMap((line) => {
    const colon = line.indexOf(":");
    return colon > 0 ? [[line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim()] as const] : [];
  });
  return new Map(entries.reverse());
}

/** Adresse aus „rfc822; max@example.com“ (RFC 3464, 2.1.2) */
const addressOf = (value: string | undefined) =>
  value
    ?.slice(value.indexOf(";") + 1)
    .replace(/[<>]/g, "")
    .trim()
    .toLowerCase();

/** Mit einer solchen Message-ID lässt sich suchen: sichtbares ASCII, höchstens so lang wie eine Zeile sein soll (RFC 5322, 2.1.1) */
const MESSAGE_ID = /^<[!-;=?-~]{1,250}>/;

/** Der Bericht aus Status und ursprünglicher Mail; null, wenn er nichts endgültig Gescheitertes nennt oder die Message-ID fehlt */
export function readDeliveryReport(status: string, original: string): DeliveryReport | null {
  const header = fieldsOf(unfold(original).split(/\r?\n\r?\n/, 1)[0]!);
  const messageId = MESSAGE_ID.exec(header.get("message-id") ?? "")?.[0];
  if (!messageId) return null;
  const failed = unfold(status)
    .split(/\r?\n\r?\n/)
    .map(fieldsOf)
    // „delayed“ heißt, der Server versucht es weiter (RFC 3464, 2.3.3)
    .filter((fields) => /^failed\b/i.test(fields.get("action") ?? ""))
    .flatMap((fields) => [addressOf(fields.get("original-recipient")), addressOf(fields.get("final-recipient"))])
    .filter((address): address is string => Boolean(address));
  return failed.length > 0 ? { messageId, failed: [...new Set(failed)] } : null;
}
