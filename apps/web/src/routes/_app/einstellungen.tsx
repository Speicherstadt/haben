import { currentFilingPeriod, isEinzelunternehmen } from "@haben/core";
import { Link, redirect, createFileRoute, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { BackupCard } from "../../components/BackupCard.tsx";
import { BankverbindungenCard } from "../../components/BankverbindungenCard.tsx";
import { BereicheCard } from "../../components/BereicheCard.tsx";
import { ArchiveSearchCard } from "../../components/ArchiveSearchCard.tsx";
import { ImportBereich } from "../../components/ImportBereich.tsx";
import { getMigration } from "../../server/functions/archive.ts";
import archiveStyles from "../../styles/archiv.css?url";
import { ArchiveTargetCard } from "../../components/ArchiveTargetCard.tsx";
import { DatevCard } from "../../components/DatevCard.tsx";
import { KontoabrufKarten } from "../../components/FintsCard.tsx";
import { ExchangeRatesCard } from "../../components/ExchangeRatesCard.tsx";
import { ExportCard } from "../../components/ExportCard.tsx";
import { SettingsExportCard } from "../../components/SettingsExportCard.tsx";
import { SettingsImportCard } from "../../components/SettingsImportCard.tsx";
import { InboxCard } from "../../components/InboxCard.tsx";
import { IntegrityCard } from "../../components/IntegrityCard.tsx";
import { DatabaseAccessCard } from "../../components/DatabaseAccessCard.tsx";
import { LatestVersionCard } from "../../components/LatestVersionCard.tsx";
import { ProcedureDocCard } from "../../components/ProcedureDocCard.tsx";
import { AccentColorCard } from "../../components/AccentColorCard.tsx";
import { LetterheadBackgroundCard, LetterheadOptionsCard } from "../../components/GestaltungCards.tsx";
import { LayoutsCard } from "../../components/LayoutsCard.tsx";
import { getLayouts } from "../../server/functions/layouts.ts";
import { getFonts } from "../../server/functions/schriften.ts";
import { FooterCard } from "../../components/FooterCard.tsx";
import { CustomerNumberCard } from "../../components/CustomerNumberCard.tsx";
import { NumberFormatCard } from "../../components/NumberFormatCard.tsx";
import { NumberingCard } from "../../components/NumberingCard.tsx";
import { PlanTemplatesCard } from "../../components/PlanTemplatesCard.tsx";
import { InvoiceAttachments } from "../../components/InvoiceAttachments.tsx";
import { getQuoteDefaultAttachments } from "../../server/functions/invoice-attachments.ts";
import { MailCard } from "../../components/MailCard.tsx";
import { MailTemplatesCard } from "../../components/MailTemplatesCard.tsx";
import { EigeneSeitenCard } from "../../components/EigeneSeitenCard.tsx";
import { OwnAccountsCard } from "../../components/OwnAccountsCard.tsx";
import { CostCentersCard } from "../../components/CostCentersCard.tsx";
import { McpCard } from "../../components/McpCard.tsx";
import { ExtractionCard } from "../../components/ExtractionCard.tsx";
import { ExtractionKeyForm } from "../../components/ExtractionKeyForm.tsx";
import { ExtractionLimitsCard } from "../../components/ExtractionLimitsCard.tsx";
import { PasskeysCard } from "../../components/PasskeysCard.tsx";
import { TageskursCard } from "../../components/TageskursCard.tsx";
import { TwoFactorCard } from "../../components/TwoFactorCard.tsx";
import { PasswordCard } from "../../components/PasswordCard.tsx";
import { SsoZugaengeCard } from "../../components/SsoZugaengeCard.tsx";
import { ZugaengeCard } from "../../components/ZugaengeCard.tsx";
import { getBackupStatus } from "../../server/functions/backup.ts";
import { getEnableBankingSettings } from "../../server/functions/bank.ts";
import { getPspSettings } from "../../server/functions/zahlungsdienstleister.ts";
import { anbieterAufzaehlung } from "../../lib/zahlungsdienstleister-text.ts";
import { SETTINGS_AREAS, settingsAreas, type SettingsArea } from "../../lib/settings-areas.ts";
import { getCompany, getExchangeRates } from "../../server/functions/company.ts";
import reportStyles from "../../styles/auswertungen.css?url";
import { getEricStatus } from "../../server/functions/eric.ts";
import { getCustomPages } from "../../server/functions/eigene-seiten.ts";
import { getExportArea } from "../../server/functions/export.ts";
import { getNumbering } from "../../server/functions/invoices.ts";
import { getInbox } from "../../server/functions/inbox.ts";
import { getAppVersions, getChainHead, getDatabaseAccessInfo } from "../../server/functions/integrity.ts";
import { getBackground, getFooterPreview, getLetterheadDesign, getLogo } from "../../server/functions/logo.ts";
import { getMailSettings } from "../../server/functions/mail.ts";
import { getMcpSettings } from "../../server/functions/mcp.ts";
import { getZugaenge } from "../../server/functions/zugang.ts";
import { getExtractionSettings } from "../../server/functions/documents.ts";
import { getVatPeriod } from "../../server/functions/vat.ts";
import { CompanyForm } from "../../components/firma/FirmaForm.tsx";
import { NavMarkCard } from "../../components/NavMarkCard.tsx";
import { getOwnAccounts } from "../../server/functions/eigene-konten.ts";
import { getCostCenters } from "../../server/functions/kostenstellen.ts";
import { SettingsHead, SettingsNav } from "../../components/SettingsNav.tsx";
import { UnitsCard } from "../../components/UnitsCard.tsx";
import { getUnits } from "../../server/functions/units.ts";
import { getBankverbindungen } from "../../server/functions/bankverbindungen.ts";
import { TaxpayerForm } from "./-einstellungen-steuerpflichtige.tsx";
import { CertificateForm, EricCard } from "./-einstellungen-elster.tsx";

/** Anbindungen unter Bank: Zugang der Installation zu Enable Banking und FinTS; die Verbindungen selbst stehen unter Geld › Verbindungen */
async function loadBankConnections() {
  const [enableBanking, zahlungsdienstleister] = await Promise.all([getEnableBankingSettings(), getPspSettings()]);
  return { enableBanking, zahlungsdienstleister };
}

/** Beleggestaltung: Logo, Briefpapier, Gestaltung, Layouts und Vorschau der Fußzeile */
async function loadGestaltung() {
  const [logo, background, design, overview, fonts, footerPreview] = await Promise.all([
    getLogo(),
    getBackground(),
    getLetterheadDesign(),
    getLayouts(),
    getFonts(),
    getFooterPreview(),
  ]);
  return { logo, background, design, layouts: overview.layouts, layoutHints: overview.hints, fonts, footerPreview };
}

export const Route = createFileRoute("/_app/einstellungen")({
  beforeLoad: ({ context, search }) => {
    if (context.oidc.only && search.bereich === "sicherheit") throw redirect({ to: "/einstellungen", search: { bereich: "zugaenge" }, replace: true });
    if (!context.oidc.only && search.bereich === "zugaenge") throw redirect({ to: "/einstellungen", search: { bereich: "sicherheit" }, replace: true });
  },
  // Den Umzug lädt nur der Bereich Import; ein Wechsel zwischen den übrigen Bereichen lädt nichts neu
  loaderDeps: ({ search }) => ({ umzug: search.bereich === "import", stichtag: search.stichtag }),
  loader: async ({ deps }) => {
    const [
      company,
      vat,
      numbering,
      eric,
      mail,
      gestaltung,
      inbox,
      exportArea,
      chainHead,
      appVersions,
      databaseAccess,
      backup,
      mcp,
      rates,
      bankConnections,
      customPages,
      zugaenge,
      extraction,
      quoteDefaultAttachments,
      ownAccounts,
      costCenters,
      units,
      bankverbindungen,
      migration,
    ] = await Promise.all([
      getCompany(),
      getVatPeriod({ data: currentFilingPeriod(new Date()) }),
      getNumbering(),
      getEricStatus(),
      getMailSettings(),
      loadGestaltung(),
      getInbox(),
      getExportArea(),
      getChainHead(),
      getAppVersions(),
      getDatabaseAccessInfo(),
      getBackupStatus(),
      getMcpSettings(),
      getExchangeRates(),
      loadBankConnections(),
      getCustomPages(),
      getZugaenge(),
      getExtractionSettings(),
      getQuoteDefaultAttachments(),
      getOwnAccounts(),
      getCostCenters(),
      getUnits(),
      getBankverbindungen(),
      deps.umzug ? getMigration({ data: { stichtag: deps.stichtag } }) : null,
    ]);
    return {
      ...company,
      certificate: vat.certificate,
      mode: vat.mode,
      numbering,
      eric,
      mail,
      ...gestaltung,
      inbox,
      ...exportArea,
      chainHead,
      appVersions,
      databaseAccess,
      backup,
      mcp,
      rates,
      ...bankConnections,
      customPages,
      zugaenge,
      extraction,
      quoteDefaultAttachments,
      ownAccounts,
      costCenters,
      units,
      bankverbindungen,
      migration,
    };
  },
  head: () => ({
    meta: [{ title: "Einstellungen · Haben" }],
    links: [reportStyles, archiveStyles].map((href) => ({ rel: "stylesheet", href })),
  }),
  validateSearch: (search: Record<string, unknown>): { bereich?: SettingsArea; stichtag?: string } => {
    const bereich = search.bereich === "zugaenge" || SETTINGS_AREAS.some((a) => a.id === search.bereich) ? (search.bereich as SettingsArea) : undefined;
    // Stichtag der Übernahme offener Posten im Umzug (letzter Tag der alten Buchhaltung)
    const stichtag = bereich === "import" && typeof search.stichtag === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.stichtag) ? search.stichtag : undefined;
    return { ...(bereich && { bereich }), ...(stichtag && { stichtag }) };
  },
  component: SettingsPage,
});

/** Wohin die Zahlungsdienstleister gehören: Sie stehen nicht hier, sondern unter Geld › Verbindungen */
function ZahlungsdienstleisterHinweis({ anbieter }: { anbieter: string[] }) {
  return (
    <section className="card" aria-labelledby="psp-heading">
      <h2 id="psp-heading">Zahlungsdienstleister und Stores</h2>
      <p className="small muted" style={{ margin: 0 }}>
        {anbieterAufzaehlung(anbieter)}, Etsy Payments und die Berichte von Google Play und App Store verbindest du unter{" "}
        <Link to="/bank/verbindungen">Geld › Verbindungen</Link>.
      </p>
    </section>
  );
}

/**
 * Der Abschnitt „Fremdwährung“ der Firmendaten (`#company-currency`) ist seit #2459 der Bereich Fremdwährung; ältere Links
 * und Lesezeichen führen dorthin. Im Browser, weil der Anker nie zum Server gelangt.
 */
function useAlterFremdwaehrungsAnker() {
  const hash = useLocation({ select: (location) => location.hash });
  const navigate = useNavigate();
  useEffect(() => {
    if (hash === "company-currency") void navigate({ to: "/einstellungen", search: { bereich: "waehrung" }, hash: undefined, replace: true });
  }, [hash, navigate]);
}

function SettingsPage() {
  useAlterFremdwaehrungsAnker();
  const { oidc, ausgeblendet } = Route.useRouteContext();
  const {
    company,
    numbering,
    logo,
    background,
    design,
    layouts,
    layoutHints,
    fonts,
    mail,
    inbox,
    exportYears,
    datev,
    chainHead,
    appVersions,
    databaseAccess,
    backup,
    mcp,
    rates,
    enableBanking,
    zahlungsdienstleister,
    customPages,
    zugaenge,
    extraction,
    quoteDefaultAttachments,
    ownAccounts,
    costCenters,
    units,
    bankverbindungen,
    footerPreview,
    ablage,
    neueInstanz,
    migration,
  } = Route.useLoaderData();
  const search = Route.useSearch();
  const bereich = search.bereich ?? "firma";
  // Ohne ?bereich zeigt das Handy nur die Liste der Bereiche, der Desktop daneben die Firma
  const uebersicht = search.bereich === undefined;
  // Eine GmbH oder UG zahlt keine Einkommensteuer; die persönlichen Angaben braucht ELSTER dort für Nachrichten und Postfach
  const areas = settingsAreas(oidc.only).map((a) =>
    a.id === "persoenlich" && !isEinzelunternehmen(company.rechtsform) ? { ...a, hint: "Für Nachrichten an das Finanzamt" } : a,
  );
  const area = areas.find((a) => a.id === bereich)!;
  return (
    <>
      <SettingsHead area={area} uebersicht={uebersicht} />
      <div className="settings-layout" data-uebersicht={uebersicht || undefined}>
        <SettingsNav areas={areas} current={bereich} uebersicht={uebersicht} />
        <div className="stack settings-content" aria-label={area.label}>
          {bereich === "firma" && (
            <>
              <CompanyForm />
              <BankverbindungenCard bankverbindungen={bankverbindungen} />
              <NavMarkCard color={company.navColor} logo={company.navLogo} logoSha256={logo?.sha256 ?? null} />
            </>
          )}
          {bereich === "persoenlich" && <TaxpayerForm />}
          {bereich === "bereiche" && (
            <>
              <BereicheCard ausgeblendet={ausgeblendet} />
              <ArchiveSearchCard enabled={company.archiveSearch} />
            </>
          )}
          {bereich === "rechnungen" && (
            <>
              <NumberingCard numbering={numbering.invoice} />
              <NumberingCard numbering={numbering.quote} />
              <NumberFormatCard
                invoice={company.invoiceNumberFormat}
                quote={company.quoteNumberFormat}
                invoiceRunning={company.invoiceCounterRunning}
                quoteRunning={company.quoteCounterRunning}
                invoicePerCustomer={company.invoiceCounterPerCustomer}
                quotePerCustomer={company.quoteCounterPerCustomer}
                deliveryNote={company.deliveryNoteNumberFormat}
                date={numbering.invoice.date}
              />
              <UnitsCard units={units} />
              <PlanTemplatesCard templates={company.paymentPlanTemplates} />
              <InvoiceAttachments kind="standard" attachments={quoteDefaultAttachments} editable />
              <CustomerNumberCard format={company.customerNumberFormat} next={company.customerNumberNext} date={numbering.invoice.date} />
            </>
          )}
          {bereich === "gestaltung" && (
            <>
              <LetterheadOptionsCard design={design} logo={logo?.sha256 ?? null} hints={layoutHints} />
              <LetterheadBackgroundCard design={design} background={background?.sha256 ?? null} hints={layoutHints} />
              <AccentColorCard color={design.accent} fromLayout={design.accentFromLayout} hint={layoutHints.accent} />
              <FooterCard design={design} seller={company} preview={footerPreview} hints={layoutHints} hidden={design.footerHidden && background !== null} />
              <LayoutsCard design={design} layouts={layouts} fonts={fonts} logo={logo?.sha256 ?? null} background={background?.sha256 ?? null} />
            </>
          )}
          {bereich === "elster" && (
            <>
              <CertificateForm />
              <EricCard />
            </>
          )}
          {bereich === "email" && (
            <>
              <MailCard data={mail} />
              <MailTemplatesCard data={mail} />
              <InboxCard data={inbox} />
            </>
          )}
          {bereich === "bank" && (
            <>
              <KontoabrufKarten data={enableBanking} />
              <ZahlungsdienstleisterHinweis anbieter={zahlungsdienstleister.anbieter.map((a) => a.name)} />
            </>
          )}
          {bereich === "zugaenge" && zugaenge.mode === "sso" && <SsoZugaengeCard accounts={zugaenge.ssoAccounts} providerName={oidc.name} />}
          {bereich === "sicherheit" && zugaenge.mode === "lokal" && (
            <>
              <PasskeysCard />
              <TwoFactorCard />
              <PasswordCard />
              <ZugaengeCard data={zugaenge} />
            </>
          )}
          {bereich === "ki" && (
            <>
              <McpCard data={mcp} />
              <ExtractionCard settings={extraction}>
                <ExtractionKeyForm stored={extraction.source === "einstellungen"} />
              </ExtractionCard>
              {extraction.provider !== null && <ExtractionLimitsCard limits={extraction.limits} />}
            </>
          )}
          {bereich === "konten" && (
            <>
              <OwnAccountsCard overview={ownAccounts} />
              <CostCentersCard costCenters={costCenters} />
            </>
          )}
          {bereich === "seiten" && <EigeneSeitenCard pages={customPages} />}
          {bereich === "waehrung" && (
            <>
              <TageskursCard tageskurs={company.tageskurs} />
              <ExchangeRatesCard data={rates} />
            </>
          )}
          {bereich === "import" && <ImportBereich migration={migration} stichtag={search.stichtag} />}
          {bereich === "export" && (
            <>
              <SettingsImportCard neueInstanz={neueInstanz} />
              <ExportCard years={exportYears} />
              <SettingsExportCard />
              <DatevCard years={exportYears} numbers={datev} />
              <ArchiveTargetCard data={ablage} />
              {/* Bis #2116 stand das hier; ältere Prüfwert-Mails verlinken weiter ?bereich=export */}
              <p className="small muted" style={{ margin: 0 }}>
                Änderungsprotokoll, Backup, Version, Datenbankzugriff und Verfahrensdokumentation stehen unter{" "}
                <Link to="/einstellungen" search={{ bereich: "betrieb" }}>
                  Prüfung und Betrieb
                </Link>
                .
              </p>
            </>
          )}
          {bereich === "betrieb" && (
            <>
              <IntegrityCard head={chainHead} />
              <BackupCard status={backup} />
              <LatestVersionCard versions={appVersions} />
              <DatabaseAccessCard access={databaseAccess} />
              <ProcedureDocCard />
            </>
          )}
        </div>
      </div>
    </>
  );
}
