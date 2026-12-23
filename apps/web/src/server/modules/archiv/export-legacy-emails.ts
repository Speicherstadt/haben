import { csv } from "./csv.ts";
import { OBJECT_LABELS, sevdeskReferences, utc } from "./export-legacy-verlauf.ts";
import type { ArchiveFile } from "./export-zip.ts";
import { legacyEmails } from "./sevdesk-zusatzdaten.ts";

/*
 * Aus sevDesk versendete E-Mails im Jahresarchiv (#3629), als Nachweis des Versands. Sie zählen nach dem Tag des Versands und
 * ändern in Haben nichts, auch nicht den Versandstatus einer Rechnung. „Weitere Anhänge“, weil sevDesk das mitgeschickte PDF
 * der Rechnung oder des Auftrags nicht nennt. Die Anhänge selbst liegen in der Dateiablage
 * (sevdesk-dateiablage.ts); die Prüfsumme führt zur Datei.
 */
export async function* sevdeskEmailFiles(year: number): AsyncGenerator<ArchiveFile> {
  const emails = (await legacyEmails()).filter((e) => e.date?.startsWith(`${year}-`));
  if (emails.length === 0) return;
  const refs = await sevdeskReferences(emails);
  yield {
    path: "sevdesk/emails.csv",
    content: csv(
      ["Datum", "Gesendet", "Von", "An", "Betreff", "Objekt", "Bezug", "Text", "Weitere Anhänge", "SHA-256 der Anhänge", "HTML", "Objekt-ID", "E-Mail-ID"],
      emails.map((e) => [
        e.date,
        utc(e.sentAt),
        e.from,
        e.to,
        e.subject,
        OBJECT_LABELS[e.objectName] ?? e.objectName,
        refs.get(`${e.objectName}/${e.objectId}`) ?? "",
        e.text,
        e.attachments?.map((a) => a.filename).join(", ") ?? "nicht abgerufen",
        e.attachments?.map((a) => a.sha256 ?? "").join(", ") ?? "",
        e.html,
        e.objectId,
        e.externalId,
      ]),
    ),
    compress: true,
  };
}
