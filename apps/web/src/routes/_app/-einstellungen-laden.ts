import { currentFilingPeriod } from "@haben/core";
import type { AbrufAnbieter, AbrufErgebnis } from "../../lib/abrufprotokoll.ts";
import { getMigration } from "../../server/functions/archive.ts";
import { getBackupStatus } from "../../server/functions/backup.ts";
import { getEnableBankingSettings } from "../../server/functions/bank.ts";
import { getBankverbindungen } from "../../server/functions/bankverbindungen.ts";
import { getBuchungsregeln } from "../../server/functions/buchungsregeln.ts";
import { getCompany, getExchangeRates } from "../../server/functions/company.ts";
import { getExtractionSettings } from "../../server/functions/documents.ts";
import { getOwnAccounts } from "../../server/functions/eigene-konten.ts";
import { getEricStatus } from "../../server/functions/eric.ts";
import { getExportArea } from "../../server/functions/export.ts";
import { getInbox } from "../../server/functions/inbox.ts";
import { getAppVersions, getChainHead, getDatabaseAccessInfo } from "../../server/functions/integrity.ts";
import { getQuoteDefaultAttachments } from "../../server/functions/invoice-attachments.ts";
import { getNumbering } from "../../server/functions/invoices.ts";
import { getBetriebe, getCostCenters } from "../../server/functions/kostenstellen.ts";
import { getMailSettings } from "../../server/functions/mail.ts";
import { getMcpSettings } from "../../server/functions/mcp.ts";
import { getVatPeriod } from "../../server/functions/vat.ts";
import { getWebhookSettings } from "../../server/functions/webhooks.ts";
import { getZugaenge } from "../../server/functions/zugang.ts";
import { loadGestaltung } from "./-einstellungen-gestaltung.ts";
import { ladeVerbindungen, type VerbindungenSuche } from "./-verbindungen-daten.ts";
import { loadStammdaten } from "./-stammdaten-daten.ts";

type EinstellungenDeps = {
  bank: boolean;
  buchungsregeln: boolean;
  anbieter?: AbrufAnbieter;
  ergebnis?: AbrufErgebnis;
  von?: string;
  bis?: string;
  umzug: boolean;
  mails?: "uebersprungen";
  profil?: string;
};

/** Bereich Bank: Zugang der Installation zu Enable Banking und FinTS, die Verbindungen der Konten (#2910) nur, wenn er offen ist */
async function loadBankConnections(bank: boolean, filter: VerbindungenSuche) {
  const [enableBanking, verbindungen] = await Promise.all([getEnableBankingSettings(), bank ? ladeVerbindungen(filter) : null]);
  return { enableBanking, verbindungen };
}

/** Die Bereiche der Einstellungen laden; der Loader setzt sie danach mit den Firmendaten zusammen. */
export function ladeEinstellungsBereiche(deps: EinstellungenDeps) {
  return Promise.all([
    getCompany(),
    getVatPeriod({ data: currentFilingPeriod(new Date()) }),
    getNumbering(),
    getEricStatus(),
    getMailSettings(),
    loadGestaltung(deps.profil),
    getInbox({ data: { skipped: deps.mails === "uebersprungen" } }),
    getExportArea(),
    getChainHead(),
    getAppVersions(),
    getDatabaseAccessInfo(),
    getBackupStatus(),
    getMcpSettings(),
    getExchangeRates(),
    loadBankConnections(deps.bank, { anbieter: deps.anbieter, ergebnis: deps.ergebnis, von: deps.von, bis: deps.bis }),
    deps.buchungsregeln ? getBuchungsregeln() : null,
    getZugaenge(),
    getExtractionSettings(),
    getQuoteDefaultAttachments(),
    getOwnAccounts(),
    getCostCenters(),
    getBetriebe(),
    loadStammdaten(),
    getBankverbindungen(),
    deps.umzug ? getMigration({ data: {} }) : null,
    getWebhookSettings(),
  ]);
}
