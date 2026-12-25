const BLOCK = 5000;

/** Lädt zu vielen Kennungen in Blöcken, einen nach dem anderen: Postgres nimmt je Abfrage höchstens 65.535 Parameter */
export async function inBloecken<T>(ids: readonly string[], lade: (block: string[]) => Promise<T[]>): Promise<T[]> {
  if (ids.length === 0) return [];
  const erste = await lade(ids.slice(0, BLOCK));
  return ids.length > BLOCK ? erste.concat(await inBloecken(ids.slice(BLOCK), lade)) : erste;
}
