import postgres from "postgres";

/*
 * Verbindung für die Tests: bigint kommt als Zahl zurück, so wie die App die Cent-Spalten über Drizzle liest
 * (`bigint(…, { mode: "number" })`, bis 2^53, #2587). Der Treiber gäbe sonst Text zurück, und jede Prüfung auf einen
 * gespeicherten Betrag vergliche Text mit Zahl. Die App liest Cent auch in rohem SQL; dort liefert ihre Verbindung weiter
 * Text, deshalb wandelt jede dieser Stellen selbst mit `Number(…)` beziehungsweise `mapWith(Number)`.
 */
export function testClient(url: string, options: { max?: number; onnotice?: (notice: postgres.Notice) => void } = {}): postgres.Sql {
  return postgres(url, {
    onnotice: () => {},
    ...options,
    types: { bigint: { to: 20, from: [20], serialize: (value: number | string) => String(value), parse: (value: string) => Number(value) } },
  });
}
