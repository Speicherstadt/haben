import { randomUUID } from "node:crypto";
import { dauerbelegAlsPositionen, type DauerbelegBetrag, type Prozent } from "@haben/core";
import type postgres from "postgres";

/**
 * Datenmigration nach den SQL-Migrationen (migrate.ts, #1975): Dauerbelege aus der Zeit vor den Positionen trugen ihren
 * Privatanteil als Prozentwert (`recurring_documents.private_share`) und Zeilen ohne eigene Kategorie. Der Lauf teilte
 * daraus je Termin eine Entnahme ab. Diese Teilung steht nur in TypeScript (positionenAusSaetzen in @haben/core), deshalb
 * läuft die Umstellung hier und nicht in SQL: Jede Zeile bekommt die Kategorie der Vorlage, die Entnahmen kommen als
 * eigene Zeilen dazu, wie der Lauf sie anlegt (dauerbelegAlsPositionen, gerundet nach docs/adr/privatanteil-rundung.md), und verweisen über den Schlüssel
 * der Zeile (`parentKey`) auf die Zeile, aus der sie abgeteilt sind; danach ist der Prozentwert 0.
 *
 * Läuft bei jedem Start und findet nach der ersten Umstellung nichts mehr. Neue Vorlagen tragen den Privatanteil als
 * Zeile. Im Audit-Log steht jede Änderung mit dem Akteur der Migration.
 */
export async function dauerbelegeAufPositionen(client: postgres.Sql): Promise<number> {
  return client.begin(async (tx) => {
    await tx`select set_config('haben.actor', 'system:migration', true)`;
    // Ob eine Vorlage aus der Zeit davor stammt, entscheidet dauerbelegAlsPositionen wie bisher der Lauf, deshalb alle;
    // ein Schlüssel an einer Zeile ohne Betrag lässt sich in SQL nicht von einer umgestellten Vorlage trennen
    const vorlagen = await tx<{ id: string; category: string; private_share: Prozent; amounts: DauerbelegBetrag[] }[]>`
      select id, category, private_share, amounts from recurring_documents order by id for update`;
    let umgestellt = 0;
    for (const vorlage of vorlagen) {
      const zeilen = dauerbelegAlsPositionen({ category: vorlage.category, privateShare: vorlage.private_share, amounts: vorlage.amounts }, randomUUID);
      // Schon umgestellt und ohne Prozentwert: nichts zu schreiben, auch kein Eintrag im Audit-Log
      if (!zeilen && vorlage.private_share === 0) continue;
      // Ein Prozentwert neben Positionen galt schon vorher nicht mehr; er wird 0, die Zeilen bleiben
      await tx`update recurring_documents set amounts = ${JSON.stringify(zeilen ?? vorlage.amounts)}::jsonb, private_share = 0 where id = ${vorlage.id}`;
      umgestellt++;
    }
    return umgestellt;
  });
}
