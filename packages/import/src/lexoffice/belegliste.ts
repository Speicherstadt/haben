import { LexofficeApiError } from "./fehler.ts";

/*
 * Grenze der Belegliste (#4520): Lexware Office liefert je Abfrage höchstens 10.000 Einträge und verlangt darüber, nach Datum
 * einzugrenzen (https://developers.lexware.io/docs/, „Paging of Resources“). Ob die API dann einen Fehler meldet oder nur
 * 10.000 Einträge nennt, ist dort nicht eindeutig; Haben behandelt beides gleich.
 */
export const VOUCHERLIST_LIMIT = 10_000;

/** Die Abfrage trifft mehr Einträge, als Lexware Office liefert */
export class SearchWindowError extends Error {}

/** Zeitraum der Anlage, beide Tage eingeschlossen (JJJJ-MM-TT) */
type Range = { from: string; to: string };

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const isTooLarge = (error: unknown) =>
  error instanceof SearchWindowError || (error instanceof LexofficeApiError && /search window size exceeded/i.test(error.message));

/**
 * Liest `pages` ohne Eingrenzung; trifft die Abfrage zu viele Einträge, halbiert es den Zeitraum der Anlage, bis jeder Teil
 * passt. Nach der Anlage, weil ungeprüfte Belege kein Belegdatum haben. Die Hälften teilen sich einen Tag, und eine an der
 * Grenze abgebrochene Abfrage hat schon Einträge geliefert: Doppelte entfernt der Aufrufer.
 */
export async function* narrowByCreation<T>(pages: (query: Record<string, string>) => AsyncGenerator<T>, now: number): AsyncGenerator<T> {
  try {
    yield* pages({});
  } catch (error) {
    if (!isTooLarge(error)) throw error;
    // Lexware Office (lexoffice) gibt es seit 2012; einen Tag voraus, weil der Tag in Berlin früher beginnt als in UTC
    yield* readRange(pages, { from: "2010-01-01", to: isoDay(now + DAY) });
  }
}

async function* readRange<T>(pages: (query: Record<string, string>) => AsyncGenerator<T>, { from, to }: Range): AsyncGenerator<T> {
  try {
    yield* pages({ createdDateFrom: from, createdDateTo: to });
  } catch (error) {
    if (!isTooLarge(error)) throw error;
    const [start, end] = [Date.parse(from), Date.parse(to)];
    if (start === end) {
      const [year, month, day] = from.split("-");
      throw new LexofficeApiError(
        `Lexware Office nennt mindestens 10.000 Belege am ${day}.${month}.${year} und liefert sie nicht vollständig`,
        0,
        "/voucherlist",
        {
          cause: error,
        },
      );
    }
    const middle = start + Math.floor((end - start) / DAY / 2) * DAY;
    yield* readRange(pages, { from, to: isoDay(middle) });
    yield* readRange(pages, { from: isoDay(end - start === DAY ? end : middle), to });
  }
}
