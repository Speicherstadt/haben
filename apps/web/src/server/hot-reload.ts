/** `import.meta.hot` von Vite, soweit hier gebraucht; im Build und in Vitest gibt es ihn nicht */
export type HotContext = { data: Record<string, unknown> } | undefined;

/**
 * Ein Wert, den der Dev-Server über das Neuladen hinweg behält: Vite wertet eine Datei nach jeder Änderung an ihr oder
 * an einem ihrer Importe neu aus, und Nitro führt danach die Plugins erneut aus. Ein Pool zu PostgreSQL oder die
 * App-Sperre entstünden dann jedes Mal neu, und die alten Verbindungen blieben offen, bis PostgreSQL keine mehr annimmt
 * (#2291). `import.meta.hot.data` behält Vite für dieselbe Datei bei, je Umgebung. Ohne `hot` (Build, Vitest) entsteht
 * der Wert bei jedem Aufruf neu, wie bisher.
 */
export function keepAcrossReloads<T>(hot: HotContext, key: string, create: () => T): T {
  if (!hot) return create();
  if (key in hot.data) return hot.data[key] as T;
  const value = create();
  hot.data[key] = value;
  return value;
}
