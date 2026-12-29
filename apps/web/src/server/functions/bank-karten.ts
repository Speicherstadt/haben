import { ACCOUNT_PURPOSES, PAYMENT_PROVIDERS, geldkonto, type Geldkontowahl } from "@haben/core";
import { amazonZugaenge, etsyZugaenge } from "../../lib/kontenkarten-marktplatz.ts";
import { storeZugaenge } from "../../lib/kontenkarten-store.ts";
import { anbieterZugaenge, vividZugaenge } from "../../lib/kontenkarten-zugaenge.ts";
import { type KontoEingabe, type KontoZugang, kontenkarten } from "../../lib/kontenkarten.ts";
import {
  callbackUrl,
  cutoverDates,
  enableBankingConfigured,
  externalSources,
  fintsConfigured,
  listConnections,
  listFintsConnections,
  listVividConnections,
  openConflicts,
  RENEW_WARNING_DAYS,
  sachkontoAuswahl,
  testkonten,
} from "../modules/bank/index.ts";
import { loadAmazonZeitplan } from "../modules/amazon/index.ts";
import { etsyAbrufStand } from "../modules/etsy/index.ts";
import { storeConnectionsSummary } from "../modules/stores/index.ts";
import { verbindungenUebersicht } from "../modules/zahlungsdienstleister/index.ts";
import { kostenstellenZurWahl } from "../modules/kostenstellen/index.ts";

/*
 * Zugänge der Kartenleiste auf der Bankseite (#1951) aus den Tabellen je Weg: Enable Banking, FinTS, Vivid und die
 * Zahlungsdienstleister mit Adapter (psp_connections, #1729), deren Verbindung ihr Konto selbst nennt, und App Store, Google
 * Play (store_connections, #2900), Etsy Payments (etsy_connections) und Amazon (amazon_sp_connections, #3138), deren Konto über
 * den Anbieter des Kontos gefunden wird.
 */

type Konto = KontoEingabe & { provider: string | null; createdAt: Date | string };

/** Zugänge der Banken: Enable Banking und FinTS, je Konto der Verbindung einer */
function bankZugaenge(
  connections: Awaited<ReturnType<typeof listConnections>>,
  fints: Awaited<ReturnType<typeof listFintsConnections>>,
  konflikte: readonly { bankAccountId: string }[],
): KontoZugang[] {
  const imKonflikt = new Set(konflikte.map((k) => k.bankAccountId));
  // Der Fehler am Konto, wie bei Vivid: Der an der Verbindung fasst alle Konten zusammen und enthält auch Konflikte
  const abruf = connections.flatMap((c) => {
    // Ist die Zustimmung abgelaufen oder abgelehnt, hilft nur „Neu anmelden“; den Status „abgelaufen“ schreibt erst der nächste Abruf
    const gueltig = c.status === "aktiv" && (c.validUntil === null || Date.parse(c.validUntil) > Date.now());
    return c.accounts.map((a) => ({
      bankAccountId: a.bankAccountId,
      art: "enablebanking" as const,
      verbindungId: c.id,
      weg: "Abruf",
      // Ein gescheiterter Lauf setzt den Zeitpunkt auch; dann zählt der letzte Import
      lastSyncAt: a.lastError ? null : c.lastSyncAt,
      // Ein offener Konflikt geht vor: „Klären“ steht nur am Status „Konflikt“
      fehler: gueltig && !imKonflikt.has(a.bankAccountId) ? (a.lastError ?? null) : null,
      abgelaufen: c.status === "abgelaufen",
      laeuftAbAm: c.renewSoon ? c.validUntil : null,
    }));
  });
  const perFints = fints.flatMap((c) =>
    c.accounts.map((a) => ({
      bankAccountId: a.bankAccountId,
      art: "fints" as const,
      verbindungId: c.id,
      weg: "FinTS",
      lastSyncAt: c.lastSyncAt,
      fehler: c.status === "fehler" ? (c.lastError ?? "Fehler") : null,
      freigabe: c.status === "tan",
    })),
  );
  return [...abruf, ...perFints];
}

/** Stand des Kontoabrufs für die Bankseite und daraus die Karten aller Konten */
export async function abrufUndKarten(accounts: readonly Konto[], alleKonten = accounts) {
  const [connections, fintsConnections, vividConnections, konflikte, zahlungsdienstleister, stores, etsy, amazon, quellen, test] = await Promise.all([
    listConnections(),
    listFintsConnections(),
    listVividConnections(),
    openConflicts(),
    verbindungenUebersicht(),
    storeConnectionsSummary(),
    etsyAbrufStand(),
    loadAmazonZeitplan(),
    externalSources(),
    testkonten(),
  ]);
  const jetzt = new Date();
  const zugaenge = [
    ...bankZugaenge(connections, fintsConnections, konflikte),
    ...vividZugaenge(vividConnections),
    ...anbieterZugaenge(zahlungsdienstleister, jetzt, RENEW_WARNING_DAYS),
    ...storeZugaenge(stores, alleKonten),
    ...etsyZugaenge(etsy && { ...etsy, konflikt: konflikte.some((k) => k.provider === "etsy") }, accounts),
    ...amazonZugaenge(amazon, accounts),
  ];
  return {
    sync: {
      configured: await enableBankingConfigured(),
      callbackUrl: callbackUrl(),
      connections,
      /** Offene Konflikte im Abruf und Stichtag je Konto (#306) */
      konflikte,
      stichtage: await cutoverDates(),
    },
    fints: { configured: fintsConfigured(), connections: fintsConnections },
    vivid: { connections: vividConnections },
    /** Verbindungen zu Zahlungsdienstleistern mit Abruf (#1729), für die Aktionen am gewählten Konto und die Einrichtung */
    zahlungsdienstleister,
    karten: kontenkarten({ accounts, alleKonten, zugaenge, konflikte, externe: quellen.map((q) => q.accountId), testkonten: test, jetzt }),
  };
}

/**
 * Zwecke und Arten für „Name und Zweck“ und „Konto hinzufügen“, dazu das Sachkonto je Konto zur Anzeige und die schon
 * vergebenen Bank-Sachkonten für die Auswahl (#1853)
 */
export async function kontenAngaben(accounts: readonly (Geldkontowahl & { id: string })[]) {
  const [auswahl, kostenstellen] = await Promise.all([sachkontoAuswahl(), kostenstellenZurWahl()]);
  return {
    purposes: Object.entries(ACCOUNT_PURPOSES).map(([value, label]) => ({ value, label })),
    providers: Object.entries(PAYMENT_PROVIDERS).map(([value, p]) => ({ value, label: p.label })),
    ...auswahl,
    kostenstellen,
    ledgers: Object.fromEntries(accounts.map((a) => [a.id, geldkonto(auswahl.kontenrahmen, a)] as const)),
  };
}
