/** Höchstens so viele Bytes an Dateien in einer Anfrage; feste Größe, keine Einstellung */
export const TEIL_GROESSE = 32 * 1024 * 1024;

/**
 * Name der leeren Datei, die im Formular statt der hochgeladenen steht, mit der ID des Uploads dahinter. Am Namen statt
 * am Typ erkennbar: Bun liest unbekannte Typen eines Formulars als application/octet-stream. Name und Typ der Datei
 * kennt der Server aus der Ankündigung.
 */
const VERWEIS_PRAEFIX = "haben-teil-upload-";

/** Die ID des Uploads, wenn `wert` ein Verweis ist */
export function verweisId(wert: FormDataEntryValue): string | null {
  if (!(wert instanceof File) || wert.size > 0 || !wert.name.startsWith(VERWEIS_PRAEFIX)) return null;
  return wert.name.slice(VERWEIS_PRAEFIX.length);
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function geprueft(antwort: Response): Promise<Response> {
  if (!antwort.ok) throw Object.assign(new Error((await antwort.text()) || `Hochladen fehlgeschlagen (${antwort.status}).`), { status: antwort.status });
  return antwort;
}

/** Lädt die Datei Teil für Teil hoch, jeden mit seinem SHA-256, und gibt die ID des Uploads zurück */
async function inTeilenHochladen(datei: File, senden: typeof fetch): Promise<string> {
  const beginn = await geprueft(
    await senden("/api/hochladen", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: datei.name, type: datei.type, size: datei.size, sha256: await sha256Hex(await datei.arrayBuffer()) }),
    }),
  );
  const { id } = (await beginn.json()) as { id: string };
  const offsets = Array.from({ length: Math.ceil(datei.size / TEIL_GROESSE) }, (_, i) => i * TEIL_GROESSE);
  // Nacheinander: Der Server hängt jeden Teil an seinen Vorgänger an
  for (const offset of offsets) {
    const teil = await datei.slice(offset, offset + TEIL_GROESSE).arrayBuffer();
    await geprueft(
      await senden(`/api/hochladen?id=${id}&offset=${offset}`, { method: "PUT", headers: { "x-teil-sha256": await sha256Hex(teil) }, body: teil }),
    );
  }
  return id;
}

/**
 * Eine einzelne kleine Datei bleibt im Formular. Mehrere Dateien gehen einzeln vorab hoch, große in Teilen; im Formular
 * stehen dann nur Verweise, unter denselben Feldnamen und an denselben Stellen. Ändert `form` selbst. So bleibt auch eine
 * gemeinsame Verarbeitung mehrerer Dateien (etwa ein Importpaket) unverändert. Seite und Service Worker nutzen denselben
 * Weg; hier stehen deshalb weder TanStack- noch DOM-Imports. Die Seite übergibt ihren Transport mit SSO-Erneuerung.
 */
export async function grosseDateienAuslagern(form: FormData, senden: typeof fetch = fetch): Promise<void> {
  const eintraege = [...form.entries()];
  const mehrereDateien = eintraege.filter(([, wert]) => wert instanceof File).length > 1;
  const neu: [string, FormDataEntryValue][] = [];
  for (const [name, wert] of eintraege) {
    if (wert instanceof File && (mehrereDateien || wert.size > TEIL_GROESSE)) {
      neu.push([name, new File([], VERWEIS_PRAEFIX + (await inTeilenHochladen(wert, senden)))]);
    } else {
      neu.push([name, wert]);
    }
  }
  if (neu.every(([, wert], i) => wert === eintraege[i]![1])) return;
  for (const name of new Set(eintraege.map(([name]) => name))) form.delete(name);
  for (const [name, wert] of neu) form.append(name, wert);
}
