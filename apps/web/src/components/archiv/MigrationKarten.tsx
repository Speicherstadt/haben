import { useState } from "react";
import { BuchhaltungsButlerImport } from "./BuchhaltungsButlerImport.tsx";
import { FastbillReceipts } from "./FastbillReceipts.tsx";
import { FastbillArticles, fastbillUsageText } from "./FastbillTeile.tsx";
import { ImportCard } from "./MigrationImportCard.tsx";
import { Connection } from "./MigrationVerbindung.tsx";
import { OffeneZeiten } from "./OffeneZeiten.tsx";
import { PapierkramExportImport } from "./PapierkramExportImport.tsx";
import { SevdeskExportImport } from "./SevdeskExportImport.tsx";
import { WebBackup } from "./WebBackup.tsx";
import { WisoImport } from "./WisoImport.tsx";
import { WisoAssets } from "./WisoAssets.tsx";
import { WisoContacts } from "./WisoContacts.tsx";
import type { MigrationData, Source } from "./migration-quellen.ts";

export function MigrationCards({ source, data }: { source: Source; data: MigrationData }) {
  switch (source) {
    case "lexoffice":
      return <LexofficeCard data={data} />;
    case "sevdesk":
      return <SevdeskCard data={data} />;
    case "fastbill":
      return <FastbillCard data={data} />;
    case "papierkram":
      return <PapierkramCard data={data} />;
    case "moco":
      return <MocoCard data={data} />;
    case "accountable":
      return <AccountableCard initial={data.accountableImport} />;
    case "buchhaltungsbutler":
      return <BuchhaltungsButlerImport initial={data.bbImport} />;
    case "wiso":
      return (
        <>
          <WisoImport initial={data.wisoImport} />
          <WisoAssets />
          <WisoContacts />
        </>
      );
    case "papierkram-export":
      return <PapierkramExportImport initial={data.papierkramExportImport} />;
  }
}

function LexofficeCard({ data }: { data: MigrationData }) {
  const { connection, lastImport } = data;
  return (
    <>
      <Connection source="lexoffice" connected={connection ? { name: connection.organizationName || "Lexware Office", since: connection.createdAt } : null} />
      {!connection && <WebBackup />}
      <ImportCard key={lastImport?.id ?? "neu"} source="lexoffice" connected={Boolean(connection)} initial={lastImport} />
    </>
  );
}

function MocoCard({ data }: { data: MigrationData }) {
  const { mocoConnection, mocoImport } = data;
  const [importing, setImporting] = useState(mocoImport?.status === "laeuft");
  return (
    <>
      <Connection source="moco" connected={mocoConnection ? { name: `${mocoConnection.domain}.mocoapp.com`, since: mocoConnection.createdAt } : null} />
      <ImportCard key={mocoImport?.id ?? "neu"} source="moco" connected={Boolean(mocoConnection)} initial={mocoImport} onRunning={setImporting} />
      {mocoConnection && <OffeneZeiten source="moco" importing={importing} />}
    </>
  );
}

function PapierkramCard({ data }: { data: MigrationData }) {
  const { papierkramConnection, papierkramImport } = data;
  return (
    <>
      <Connection
        source="papierkram"
        connected={papierkramConnection ? { name: `${papierkramConnection.domain}.papierkram.de`, since: papierkramConnection.createdAt } : null}
      />
      <ImportCard key={papierkramImport?.id ?? "neu"} source="papierkram" connected={Boolean(papierkramConnection)} initial={papierkramImport} />
    </>
  );
}

function SevdeskCard({ data }: { data: MigrationData }) {
  const { sevdeskConnection, sevdeskImport, sevdeskExportImport } = data;
  return (
    <>
      <Connection source="sevdesk" connected={sevdeskConnection ? { name: "sevDesk", since: sevdeskConnection.createdAt } : null} />
      <ImportCard key={sevdeskImport?.id ?? "neu"} source="sevdesk" connected={Boolean(sevdeskConnection)} initial={sevdeskImport} />
      <SevdeskExportImport key={`sevdesk-export-${sevdeskExportImport?.id ?? "neu"}`} initial={sevdeskExportImport} api={Boolean(sevdeskConnection)} />
    </>
  );
}

function FastbillCard({ data }: { data: MigrationData }) {
  const { fastbillConnection, fastbillPlans, fastbillUsage, fastbillImport, fastbillReceipts } = data;
  const [importing, setImporting] = useState(fastbillImport?.status === "laeuft");
  return (
    <>
      <Connection
        source="fastbill"
        plans={fastbillPlans}
        connected={
          fastbillConnection
            ? {
                name: fastbillConnection.email,
                since: fastbillConnection.createdAt,
                detail: `Tarif ${fastbillPlans.find((plan) => plan.callsPerHour === fastbillConnection.callsPerHour)?.label ?? ""}, ${fastbillConnection.callsPerHour} Anfragen pro Stunde.${fastbillUsageText(fastbillUsage, fastbillConnection.callsPerHour)}`,
              }
            : null
        }
      />
      <ImportCard
        key={fastbillImport?.id ?? "neu"}
        source="fastbill"
        connected={Boolean(fastbillConnection)}
        initial={fastbillImport}
        onRunning={setImporting}
      />
      <FastbillReceipts receipts={fastbillReceipts} running={fastbillImport?.status === "laeuft"} />
      {fastbillConnection && <FastbillArticles />}
      {fastbillConnection && <OffeneZeiten source="fastbill" importing={importing} />}
    </>
  );
}

function AccountableCard({ initial }: { initial: MigrationData["accountableImport"] }) {
  return <ImportCard key={initial?.id ?? "neu"} source="accountable" connected initial={initial} />;
}
