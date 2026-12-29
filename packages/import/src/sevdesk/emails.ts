import { mapSevStoredDocument } from "./dateiablage.ts";
import { refId } from "./map.ts";
import type { SevEmail, SevStoredDocument } from "./types-zusatzdaten.ts";
import { replaceTags, sevPlainText } from "./vorlagen.ts";

/*
 * Aus sevDesk versendete E-Mails (#3629), nur fürs Archiv: Die Antworten bleiben unverändert in sevdesk_list_snapshots,
 * diese Funktionen lesen sie für den Jahresexport. Aufbau belegt am echten Konto (Version 1.0, 22.12.2026,
 * test-fixtures/sevdesk/buchhaltung-1.0/emails.json).
 */

/** Anhänge einer E-Mail: Die Antwort von /Document nennt die E-Mail nicht, nur die Abfrage je E-Mail kennt den Bezug */
export interface SevEmailDocuments {
  emailId: string;
  documents: SevStoredDocument[];
}

export interface SevSentEmail {
  externalId: string;
  /** Zeitpunkt wie in sevDesk, in deutscher Zeit mit Versatz („2026-12-17T00:15:46+01:00“) */
  sentAt: string;
  /** Kalendertag in deutscher Zeit; null, wenn unlesbar */
  date: string | null;
  /** Rechnung oder Auftrag, zu dem die E-Mail gehört */
  objectName: string;
  objectId: string;
  from: string;
  /** Alle Empfänger mit Komma getrennt; Kopien (Cc, Bcc) nennt sevDesk nicht */
  to: string;
  subject: string;
  /** Schlichter Text; Verweise und Tabellen stehen vollständig nur in `html` */
  text: string;
  html: string;
  /**
   * Zusätzlich angehängte Dateien; null, wenn der Abruf sie nicht bekommen hat. Das PDF der Rechnung oder des Auftrags nennt
   * sevDesk hier nicht: Am geprüften Konto trug keine Datei eine Rechnungsnummer, und viele E-Mails ohne Eintrag kündigten im
   * Text eine Anlage an.
   */
  attachments: { documentId: string; filename: string; sha256: string | null }[] | null;
}

const noFolders = new Map<string, string>();

/** Zeichen, die sevPlainText nicht auflöst, weil sie in Textvorlagen nicht vorkommen */
const ENTITIES: Record<string, string> = {
  auml: "ä",
  ouml: "ö",
  uuml: "ü",
  Auml: "Ä",
  Ouml: "Ö",
  Uuml: "Ü",
  szlig: "ß",
  euro: "€",
  apos: "'",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  bdquo: "„",
  ldquo: "“",
  rdquo: "”",
};

/**
 * Ein Tag bis zu seinem Ende. Ein „>“ in einem Attributwert mit Anführungszeichen beendet es nicht. Ein Wert mit „<“ gilt als
 * offen gelassen, dann endet das Tag am nächsten „>“: Das lässt höchstens einen Rest stehen, verschluckt aber keinen Text.
 * Ebenso bei einem „<“ zwischen den Attributen; so liest keine Suche über das nächste Tag hinaus.
 */
const TAG = /<\s*(\/?)([a-z][a-z0-9]*)(?:(?:[^<>=]|=(?!\s*["'])|=\s*"[^"<]*"|=\s*'[^'<]*')*>|[^>]*>)/gi;
const NEW_LINE_AT = new Set(["br", "hr", "/p", "/div", "/li", "/tr", "/h1", "/h2", "/h3", "/h4", "/h5", "/h6"]);
const SPACE_AT = new Set(["/td", "/th"]);

function tagText(slash: string, name: string): string {
  const tag = slash + name.toLowerCase();
  return NEW_LINE_AT.has(tag) ? "\n" : SPACE_AT.has(tag) ? " " : "";
}

const HIDDEN_START = /<!--|<(style|script|head)\b/gi;
const HIDDEN_END: Record<string, RegExp> = { "": /-->/g, style: /<\/style\s*>/gi, script: /<\/script\s*>/gi, head: /<\/head\s*>/gi };

/** Lässt Kommentare, style, script und head samt Inhalt weg; ohne Ende bleiben sie stehen, und nach dem Ende sucht Haben dann nur einmal */
function withoutHidden(html: string): string {
  const parts: string[] = [];
  const openEnded = new Set<string>();
  // let: Ende des zuletzt weggelassenen Stücks
  let after = 0;
  for (const start of html.matchAll(HIDDEN_START)) {
    const kind = (start[1] ?? "").toLowerCase();
    if (start.index < after || openEnded.has(kind)) continue;
    const pattern = HIDDEN_END[kind]!;
    pattern.lastIndex = start.index + start[0].length;
    const end = pattern.exec(html);
    if (!end) {
      openEnded.add(kind);
      continue;
    }
    parts.push(html.slice(after, start.index));
    after = end.index + end[0].length;
  }
  return parts.join("") + html.slice(after);
}

/** Eine E-Mail ist ganz HTML, anders als eine Textvorlage mit Platzhaltern: Jede Auszeichnung fällt weg, auch unbekannte */
const emailText = (html: string | null | undefined) =>
  sevPlainText(
    replaceTags(withoutHidden(html ?? ""), TAG, (_tag, slash = "", name = "") => tagText(slash, name)).replace(
      /&([a-z]+);/gi,
      (entity, name: string) => ENTITIES[name] ?? entity,
    ),
  );

export function mapSevEmail(raw: SevEmail, documents: readonly SevStoredDocument[] | null): SevSentEmail {
  return {
    externalId: String(raw.id),
    sentAt: raw.create ?? "",
    date: /^\d{4}-\d{2}-\d{2}/.exec(raw.create ?? "")?.[0] ?? null,
    objectName: raw.object?.objectName ?? "",
    objectId: refId(raw.object) ?? "",
    from: raw.from?.trim() ?? "",
    to: raw.to?.trim() ?? "",
    subject: raw.subject?.trim() ?? "",
    text: emailText(raw.text),
    html: raw.text ?? "",
    attachments:
      documents?.map((d) => {
        const { documentId, filename, contentHash } = mapSevStoredDocument(d, noFolders);
        return { documentId, filename, sha256: contentHash };
      }) ?? null,
  };
}
