import type { KontoZugang } from "./kontenkarten.ts";

/*
 * Zugänge der Zahlungsdienstleister (#1951), von FinTS und von Vivid (#2478) für die Kartenleiste, ohne Serverfunktionen, damit
 * Tests sie laden können
 */

type Verbindung = {
  id: string;
  provider: string;
  bankAccountId: string | null;
  lastSyncAt: Date | string | null;
  lastError: string | null;
  zugangGueltigBis: Date | string | null;
  /** Offene Konflikte des Abrufs an dieser Verbindung */
  konflikte?: readonly unknown[];
};

/**
 * Je Verbindung mit Konto ein Zugang, beim Anbieter genannt („Stripe“). „Läuft ab“ ab `vorlaufTage` vor dem Ablauf des Zugangs,
 * dieselbe Frist wie bei Enable Banking (RENEW_WARNING_DAYS); danach „abgelaufen“.
 */
export function anbieterZugaenge(
  uebersicht: { anbieter: { provider: string; name: string }[]; verbindungen: Verbindung[] },
  jetzt: Date,
  vorlaufTage: number,
): KontoZugang[] {
  const name = new Map(uebersicht.anbieter.map((a) => [a.provider, a.name]));
  return uebersicht.verbindungen.flatMap((v) => {
    if (!v.bankAccountId) return [];
    const bis = v.zugangGueltigBis ? new Date(v.zugangGueltigBis) : null;
    const tage = bis ? (bis.getTime() - jetzt.getTime()) / 86_400_000 : null;
    return [
      {
        bankAccountId: v.bankAccountId,
        art: "psp" as const,
        verbindungId: v.id,
        weg: name.get(v.provider) ?? v.provider,
        lastSyncAt: v.lastSyncAt,
        // Ein Konflikt lehnt den Abruf ab und steht dann auch in lastError; die Karte zeigt ihn als „Konflikt“ mit „Klären“
        fehler: v.konflikte?.length ? null : v.lastError,
        abgelaufen: tage !== null && tage < 0,
        laeuftAbAm: tage !== null && tage >= 0 && tage <= vorlaufTage ? bis : null,
      },
    ];
  });
}

type Bankverbindung = {
  id: string;
  /** „tan“ gibt es nur bei FinTS */
  status: "aktiv" | "tan" | "fehler";
  lastSyncAt: Date | string | null;
  lastError: string | null;
  accounts: readonly { bankAccountId: string; lastError?: string }[];
};

/** Offener Konflikt an einem Konto (openConflicts) */
type Konflikt = { bankAccountId: string };

/**
 * Je Konto einer Verbindung ein Zugang. Der Fehler ist der am Konto: Der an der Verbindung fasst alle Konten zusammen und
 * enthält auch Konflikte. Nur ein abgelehnter Zugang aus der Zeit davor steht noch allein an der Verbindung.
 *
 * Lehnt die Bank den Zugang ab (Status „fehler“), ruft Haben bis zu einem neuen kein Konto mehr ab; das geht einem offenen
 * Konflikt vor. Einen Ausfall versucht Haben von selbst wieder: Dann geht der Konflikt vor, denn „Klären“ steht nur an ihm.
 */
function bankZugaenge(weg: Pick<KontoZugang, "art" | "weg">, verbindungen: readonly Bankverbindung[], konflikte: readonly Konflikt[]): KontoZugang[] {
  const imKonflikt = new Set(konflikte.map((k) => k.bankAccountId));
  return verbindungen.flatMap((v) => {
    const versuchtWieder = v.status === "aktiv";
    return v.accounts.map((a) => ({
      ...weg,
      bankAccountId: a.bankAccountId,
      verbindungId: v.id,
      // Ein gescheiterter planmäßiger Lauf setzt den Zeitpunkt auch; dann zählt der letzte Import
      lastSyncAt: versuchtWieder && !a.lastError ? v.lastSyncAt : null,
      fehler:
        v.status === "fehler" ? (a.lastError ?? v.lastError ?? "Fehler") : versuchtWieder && !imKonflikt.has(a.bankAccountId) ? (a.lastError ?? null) : null,
      freigabe: v.status === "tan",
      versuchtWieder,
    }));
  });
}

export const fintsZugaenge = (verbindungen: readonly Bankverbindung[], konflikte: readonly Konflikt[]) =>
  bankZugaenge({ art: "fints", weg: "FinTS" }, verbindungen, konflikte);

export const vividZugaenge = (verbindungen: readonly Bankverbindung[], konflikte: readonly Konflikt[]) =>
  bankZugaenge({ art: "vivid", weg: "Vivid" }, verbindungen, konflikte);
