import { kalenderjahr } from "@haben/core";
import { readEInvoice } from "@haben/dokumente";
import { withActor } from "../../db/actor.ts";
import { storeFile } from "../../storage.ts";
import { formatDate } from "../../../lib/format.ts";
import { startInHaben } from "../auswertungen/index.ts";
import { discardOutgoing } from "../belege/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { InvoiceError, korrekturVorStartProblem, rechnungDerKorrektur } from "../rechnungen/index.ts";
import { archiveFetchedFile } from "./archive.ts";

/*
 * Storno oder Korrektur aus dem Fremdsystem zu einer Rechnung vor dem Start in Haben, die im alten Programm nicht bezahlt
 * war (#2911): Sie hebt nur die Forderung in den alten Büchern auf und wirkt dort, Haben bucht sie nicht. Das Original
 * gehört trotzdem aufbewahrt (§ 147 AO); Haben legt es unter „Sonstiges“ im Archiv ab, im Jahr der Korrektur. Kommt die
 * Datei aus „Zu übernehmen“, ist der Eintrag danach verworfen, damit sie nicht wieder angeboten wird. Bei Soll mindert die
 * Korrektur die Steuer im Monat ihres Datums; das trägt man von Hand in die Voranmeldung ein, die Notiz erinnert daran.
 */

export async function archiveKorrekturVorStart(
  actor: string,
  input: { number: string; issueDate: string },
  file: { bytes: Uint8Array; filename: string; mimeType: string },
  postfach: string | null,
): Promise<{ archiveFileId: string }> {
  const read = await readEInvoice(file).catch(() => null);
  if (!read) throw new InvoiceError("Ein Storno oder eine Korrektur zu einer Rechnung vor dem Start legt Haben nur aus einer E-Rechnung (ZUGFeRD) im PDF ab.");
  const xml = read.invoice;
  const sha256 = await storeFile(file.bytes);
  return withActor(actor, async (tx) => {
    // Dieselbe Prüfung wie beim Übernehmen: nur eine Minderung zu einer Rechnung vor dem Start gehört hierher
    const problem = korrekturVorStartProblem(xml, await startInHaben(tx), input);
    if (problem) throw new InvoiceError(problem);
    const rechnung = rechnungDerKorrektur(xml)!;
    const soll = (await loadCompany(tx)).versteuerung === "soll";
    // Erst der Eintrag (er hält die Kette im Audit-Log), dann das Archiv
    if (postfach) await discardOutgoing(actor, postfach, tx);
    const archiveFileId = await archiveFetchedFile(tx, {
      bytes: file.bytes,
      sha256,
      filename: file.filename,
      kind: "sonstiges",
      year: kalenderjahr(input.issueDate),
      note: `${input.number} vom ${formatDate(input.issueDate)}: Storno oder Korrektur der Rechnung ${rechnung.number} vom ${formatDate(rechnung.issueDate)} aus den alten Büchern, dort nicht bezahlt; in Haben nicht gebucht.${soll ? ` Die Minderung der Umsatzsteuer gehört in die Voranmeldung ${input.issueDate.slice(5, 7)}/${kalenderjahr(input.issueDate)} (Werte von Hand ändern).` : ""}`,
    });
    return { archiveFileId };
  });
}
