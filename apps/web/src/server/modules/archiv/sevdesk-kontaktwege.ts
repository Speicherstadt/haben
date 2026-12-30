import { SEV_WAY_TYPES, SevdeskApiError, type SevCommunicationWay, type SevdeskClient, type SevWayType, sevWaysByContact } from "@haben/import";
import type { LexofficeImportProgress } from "../../db/schema.ts";

/* Abruf der Kontaktwege aus sevDesk (#916); an den Kontakt schreibt sie umzug-kontaktwege.ts */

/** Alle Kontaktwege je Kontakt. Eine Sicherung aus einem älteren Skript enthält nur die E-Mail-Adressen; den Rest nennt der Abruf. */
export async function loadSevdeskContactWays(client: SevdeskClient, progress: LexofficeImportProgress): Promise<Map<string, SevCommunicationWay[]>> {
  const lists: (SevCommunicationWay[] | null)[] = [];
  for (const type of SEV_WAY_TYPES) lists.push(await loadType(client, type));
  if (lists.includes(null))
    progress.failed.push({
      lexofficeId: "sevdesk/communicationway",
      number: "Kontakte",
      message: "Der Sicherung fehlen Telefonnummern und Webseiten. Kopiere das Skript neu, sichere noch einmal und lade alle Teile hoch.",
    });
  return sevWaysByContact(lists.flatMap((list) => list ?? []));
}

/** null, wenn die Anfrage nicht in der Sicherung steht (410 von wiedergabeFetch); die E-Mail-Adressen enthält jede */
async function loadType(client: SevdeskClient, type: SevWayType): Promise<SevCommunicationWay[] | null> {
  const ways: SevCommunicationWay[] = [];
  try {
    for await (const way of client.communicationWays(type)) ways.push(way);
  } catch (error) {
    if (type !== "EMAIL" && error instanceof SevdeskApiError && error.status === 410) return null;
    throw error;
  }
  return ways;
}
