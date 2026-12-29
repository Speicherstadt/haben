import type { KontoZugang } from "./kontenkarten.ts";

/* Zugänge der Zahlungsdienstleister (#1951) und von Vivid (#2478) für die Kartenleiste, ohne Serverfunktionen, damit Tests sie laden können */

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

type VividVerbindung = {
  id: string;
  status: "aktiv" | "fehler";
  lastSyncAt: Date | string | null;
  lastError: string | null;
  accounts: readonly { bankAccountId: string; lastError?: string }[];
};

/**
 * Je Konto einer Vivid-Verbindung ein Zugang. Der Fehler ist der am Konto: Der an der Verbindung fasst alle Konten zusammen und
 * enthält auch Konflikte. Nur ein vor #2478 abgelehnter Schlüssel steht noch allein an der Verbindung.
 */
export function vividZugaenge(verbindungen: readonly VividVerbindung[]): KontoZugang[] {
  return verbindungen.flatMap((v) =>
    v.accounts.map((a) => ({
      bankAccountId: a.bankAccountId,
      art: "vivid" as const,
      verbindungId: v.id,
      weg: "Vivid",
      lastSyncAt: v.lastSyncAt,
      fehler: a.lastError ?? (v.status === "fehler" ? (v.lastError ?? "Fehler") : null),
    })),
  );
}
