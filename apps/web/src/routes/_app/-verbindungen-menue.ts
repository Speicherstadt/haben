import { amazonMenuePunkt } from "../../components/AmazonAbruf.tsx";
import { ausschlussMenuePunkt } from "../../components/BankKontoAusschliessen.tsx";
import type { ActionMenuItem } from "../../components/MoreActionsMenu.tsx";
import type { KontoAbruf } from "./-bank-abruf.tsx";
import type { Zeile } from "./-verbindungen-zeilen.tsx";

/* Menü `⋯` der Zeilen auf der Seite Verbindungen (-verbindungen-zeilen.tsx) */

/** Menü `⋯` einer Zeile: Name und Zweck, Bearbeiten oder Zugang, Nachholen, Quelle, Ausschließen, Trennen bzw. Entfernen */
export function zeilenMenue(
  zeile: Zeile,
  {
    abruf,
    nameUndZweck,
    quelleFreigeben,
    ausschliessen,
    stilllegen,
    standard,
    kannQuelle,
    amazon,
    einrichten,
  }: {
    abruf: KontoAbruf;
    nameUndZweck: (id: string) => void;
    quelleFreigeben: (id: string) => void;
    ausschliessen: ((id: string) => void) | null;
    stilllegen: (id: string) => void;
    /** Standardkonto wählen oder zurücknehmen; null, solange es nur ein Konto gibt */
    standard: ((id: string, an: boolean) => void) | null;
    kannQuelle: boolean;
    /** Zum Abschnitt, in dem der Abruf eines Stores eingerichtet wird (#3940) */
    einrichten: (anbieter: string) => void;
    /** Amazon-Konten bekommen einen Menüpunkt für den SP-API-Abruf (#1947) */
    amazon?: { konten: Set<string>; starten: (wo: "abschnitt" | "seite") => void; laeuft: boolean } | null;
  },
): ActionMenuItem[] {
  const z = zeile.zugang;
  const id = zeile.kontoId;
  const items: ActionMenuItem[] = [];
  // FinTS sperrt Zugang und Trennen, solange an einer Zeile ein Schritt der Bank offen ist oder eine Anfrage läuft; der
  // Grund steht in der Zeile (grundId)
  const f = z?.art === "fints" ? abruf.finde(z).fints : undefined;
  const grund = (mitTrennen: boolean) => (f && abruf.fints.grund(f, mitTrennen) ? grundId(f, zeile, abruf) : undefined);
  if (id && amazon?.konten.has(id)) items.push(amazonMenuePunkt(amazon));
  const store = zeile.einrichten;
  if (store) items.push({ key: "einrichten", label: "Abruf einrichten", onSelect: () => einrichten(store) });
  if (id) items.push({ key: "name", label: "Name und Zweck …", onSelect: () => nameUndZweck(id) });
  if (id && standard) {
    const an = zeile.standard ?? false;
    items.push({ key: "standard", label: "Beim Öffnen von Bank zeigen", checked: an, onSelect: () => standard(id, !an) });
  }
  if (z?.art === "enablebanking" && abruf.finde(z).eb?.kontenwahl)
    items.push({ key: "waehlen", label: "Konten wählen …", disabled: abruf.eb.gesperrt, onSelect: () => abruf.kontenWaehlen(z) });
  // Zugang und Trennen eines Stores liegen in seinem Abschnitt, nicht an der Zeile des Kontos (#2900)
  if (z && z.art !== "store") {
    const label = z.art === "psp" ? "Bearbeiten …" : z.art === "enablebanking" ? "Neu anmelden" : "Zugang ändern";
    items.push({ key: "zugang", label, disabled: abruf.zugangGesperrt(z), beschreibung: grund(false), onSelect: () => abruf.zugangAendern(z) });
  }
  const psp = z?.art === "psp" ? abruf.finde(z).psp : undefined;
  if (psp?.nachholbar)
    items.push({ key: "nachholen", label: "Bankgutschriften nachholen …", disabled: abruf.psp.gesperrt, onSelect: () => abruf.psp.nachholenFragen(psp) });
  if (id && kannQuelle) items.push({ key: "quelle", label: "Externe Quelle hinzufügen …", onSelect: () => quelleFreigeben(id) });
  if (id) items.push({ key: "stilllegen", label: "Konto stilllegen …", onSelect: () => stilllegen(id) });
  if (id) items.push(ausschlussMenuePunkt(id, zeile.key, ausschliessen));
  if (z && z.art !== "store") {
    const v = z.art === "vivid" ? abruf.finde(z).vivid : undefined;
    const trennt = (f ? abruf.fints.laeuft(f) : v && abruf.vivid.laeuft(v)) === "trennen";
    const label = z.art === "psp" ? "Verbindung entfernen" : trennt ? "Trenne …" : "Trennen";
    const gesperrt = f ? abruf.fints.gesperrt : z.art === "vivid" ? abruf.vivid.gesperrt : z.art === "enablebanking" ? abruf.eb.gesperrt : false;
    items.push({ key: "trennen", label, danger: true, trenner: true, disabled: gesperrt, beschreibung: grund(true), onSelect: () => abruf.trennen(z) });
  }
  return items;
}

/** ID des Satzes mit dem Grund gesperrter Knöpfe, je Zeile eigen: eine Verbindung kann mehrere Konten haben */
export function grundId(f: NonNullable<ReturnType<KontoAbruf["finde"]>["fints"]>, zeile: Zeile, abruf: KontoAbruf): string | undefined {
  const g = abruf.fints.grund(f);
  return g ? `${g.id}-${zeile.key}` : undefined;
}
