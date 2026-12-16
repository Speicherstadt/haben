/*
 * Für Tests des Abrufs über Enable Banking: Nach der Rückleitung übernimmt „Konten wählen“ alle wählbaren Konten (#2168),
 * wie es vor der Wahl jedes Verbinden tat. `hinweise` ist die Meldung der Rückleitung (Konten ohne IBAN, Fremdwährung).
 * Erst nach setupTestDb aufrufen: Die Module laden die Datenbank beim ersten Import.
 */
export async function verbindenMitAllen(actor: string, rueckleitung: { connectionId: string; ok: boolean; wahl: boolean; message: string }) {
  if (!rueckleitung.wahl) return { ...rueckleitung, hinweise: "" };
  const { chooseConnectionAccounts } = await import("./bank-sync.ts");
  const { kontenwahlLaden } = await import("./eb-kontenwahl.ts");
  const { konten } = await kontenwahlLaden(rueckleitung.connectionId);
  const uids = konten.filter((k) => !k.gesperrt).map((k) => k.uid);
  return { ...(await chooseConnectionAccounts(actor, rueckleitung.connectionId, uids)), hinweise: rueckleitung.message };
}
