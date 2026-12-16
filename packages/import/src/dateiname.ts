/* Dateiname aus dem Header Content-Disposition (RFC 6266/8187), von den Clients für Lexware Office, sevDesk, FastBill und MOCO gemeinsam genutzt. */

/**
 * Dateiname aus Content-Disposition. `filename*` (RFC 5987/8187, UTF-8 oder
 * ISO-8859-1) hat Vorrang vor `filename`. Pfadanteile und Steuerzeichen werden entfernt.
 */
export function parseContentDispositionFilename(header: string): string | null {
  const star = /(?:^|;)\s*filename\*\s*=\s*([^;]+)/i.exec(header);
  if (star) {
    const decoded = decodeExtValue(star[1]!.trim().replace(/^"(.*)"$/, "$1"));
    const clean = decoded === null ? null : sanitizeFilename(decoded);
    if (clean) return clean;
  }
  const plain = /(?:^|;)\s*filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s]+))/i.exec(header);
  if (!plain) return null;
  const raw = plain[1] !== undefined ? plain[1].replace(/\\(.)/g, "$1") : plain[2]!;
  return sanitizeFilename(raw);
}

function decodeExtValue(raw: string): string | null {
  const m = /^([^']*)'[^']*'(.*)$/.exec(raw);
  if (!m) return null;
  const charset = m[1]!.toLowerCase();
  const encoded = m[2]!;
  const bytes: number[] = [];
  for (let i = 0; i < encoded.length; i++) {
    const ch = encoded[i]!;
    if (ch === "%") {
      const hex = encoded.slice(i + 1, i + 3);
      if (!/^[0-9a-f]{2}$/i.test(hex)) return null;
      bytes.push(parseInt(hex, 16));
      i += 2;
    } else {
      const code = ch.charCodeAt(0);
      if (code > 0xff) return null;
      bytes.push(code);
    }
  }
  try {
    if (charset === "utf-8") return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes));
    if (charset === "iso-8859-1") return String.fromCharCode(...bytes);
  } catch {
    return null;
  }
  return null;
}

function sanitizeFilename(raw: string): string | null {
  const last = raw.split(/[/\\]/).pop() ?? "";
  const clean = Array.from(last)
    .filter((ch) => {
      const c = ch.codePointAt(0)!;
      return c > 0x1f && c !== 0x7f;
    })
    .join("")
    .trim();
  if (!clean || clean === "." || clean === "..") return null;
  return clean;
}
