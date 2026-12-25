/** Lädt zu vielen Kennungen in Blöcken: Postgres nimmt je Abfrage höchstens 65.535 Parameter */
export async function inBloecken<T>(ids: readonly string[], lade: (block: string[]) => Promise<T[]>): Promise<T[]> {
  const result: T[] = [];
  for (let i = 0; i < ids.length; i += 5000) result.push(...(await lade(ids.slice(i, i + 5000))));
  return result;
}
