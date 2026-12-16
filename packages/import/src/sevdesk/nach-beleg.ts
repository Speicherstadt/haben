/** Positionen nach der Kennung ihres Belegs (Feld `invoice`, `order`, `creditNote` bzw. `voucher`) */
export function byParent<P>(positions: P[], parent: string): Map<string, P[]> {
  const out = new Map<string, P[]>();
  for (const p of positions) {
    const ref = (p as Record<string, { id?: string | number } | null | undefined>)[parent];
    if (ref?.id == null || ref.id === "") continue;
    const key = String(ref.id);
    const list = out.get(key);
    if (list) list.push(p);
    else out.set(key, [p]);
  }
  return out;
}
