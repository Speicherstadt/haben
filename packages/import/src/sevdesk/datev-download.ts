import { ladeBegrenzt } from "../begrenzt-laden.ts";
import { SevdeskApiError } from "./error.ts";

/** Größte ZIP-Datei, die Haben über die API lädt; wie beim Upload von Hand (MAX_SEVDESK_EXPORT_SIZE) */
export const DATEV_EXPORT_MAX_BYTES = 100 * 1024 * 1024;

/** Dateispeicher von sevDesk für Exporte (AWS S3, belegt: test-fixtures/sevdesk/buchhaltung-1.0/datev-exportauftrag.json) */
const S3_HOST = /^[a-z0-9.-]+\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/;

const PATH = "/ExportJob/download";

/**
 * Lädt den DATEV-Export über den Link aus `jobDownloadInfo`. Der Link zeigt auf den Dateispeicher von sevDesk bei AWS S3
 * und trägt seine Berechtigung selbst (signierte Adresse); der API-Token geht nie mit. Andere Hosts, http und
 * Weiterleitungen lehnt Haben ab, damit eine fremde Antwort den Server nicht an eine beliebige Adresse schickt. Größer
 * als `maxBytes` bricht der Download ab, schon beim angekündigten und sonst beim gelesenen Umfang.
 */
export async function downloadDatevExport(
  fetchFn: typeof fetch,
  link: string,
  { signal, maxBytes = DATEV_EXPORT_MAX_BYTES }: { signal?: AbortSignal; maxBytes?: number } = {},
): Promise<Uint8Array> {
  const url = new URL(link);
  if (url.protocol !== "https:" || !S3_HOST.test(url.hostname))
    throw new SevdeskApiError("Der Link zum DATEV-Export zeigt nicht auf den Dateispeicher von sevDesk.", 0, PATH);
  const res = await fetchFn(url, { method: "GET", signal, redirect: "error" });
  if (!res.ok) throw new SevdeskApiError(`Download des DATEV-Exports fehlgeschlagen (${res.status}).`, res.status, PATH);
  const bytes = await ladeBegrenzt(res, maxBytes);
  if (!bytes) throw new SevdeskApiError(`Der DATEV-Export ist größer als ${Math.floor(maxBytes / 1024 / 1024)} MB.`, 0, PATH);
  return bytes;
}
