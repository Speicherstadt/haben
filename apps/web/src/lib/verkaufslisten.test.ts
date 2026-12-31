import type { DeliveryStatus } from "@haben/core";
import { expect, it } from "vitest";
import type { QuoteListStatus } from "../server/modules/rechnungen/index.ts";
import { ORDER_STATUSES } from "./auftraege.ts";
import { ANGEBOTSFILTER, angebotGruppe, bestaetigungPasst, filterAngebote } from "./verkaufslisten.ts";

const eigenes = (listStatus: QuoteListStatus, issueDate = "2026-07-01") => ({ imported: false as const, listStatus, issueDate });
const importiertes = (status: string, issueDate: string | null = "2026-07-01") => ({ imported: true as const, status, issueDate });

it("gruppiert die Stände der Angebote, abgelaufene bleiben offen", () => {
  const alle: QuoteListStatus[] = ["entwurf", "offen", "abgelaufen", "angenommen", "abgelehnt", "abgerechnet", "ersetzt"];
  const angebote = alle.map((stand) => eigenes(stand));
  expect(filterAngebote(angebote, {})).toEqual(angebote);
  const staende = Object.fromEntries(ANGEBOTSFILTER.map((status) => [status, filterAngebote(angebote, { status }).map((a) => a.listStatus)]));
  expect(staende).toEqual({
    entwurf: ["entwurf"],
    offen: ["offen", "abgelaufen"],
    angenommen: ["angenommen"],
    erledigt: ["abgelehnt", "abgerechnet", "ersetzt"],
  });
});

it("ordnet jeden bekannten Status importierter Angebote ein, einen unbekannten nur unter Alle", () => {
  expect(Object.keys(ORDER_STATUSES).filter((status) => !angebotGruppe(importiertes(status)))).toEqual([]);
  expect(["open", "partlyInvoiced", "rejected"].map((status) => angebotGruppe(importiertes(status)))).toEqual(["offen", "angenommen", "erledigt"]);
  const unbekannt = [importiertes("neu im Export")];
  expect(filterAngebote(unbekannt, {})).toEqual(unbekannt);
  for (const status of ANGEBOTSFILTER) expect(filterAngebote(unbekannt, { status })).toEqual([]);
});

it("filtert Angebote nach Angebotsdatum, beide Grenzen eingeschlossen; ohne Datum nur ohne Zeitraum", () => {
  const [davor, erster, letzter, danach] = ["2026-06-30", "2026-07-01", "2026-09-30", "2026-10-01"].map((tag) => eigenes("offen", tag));
  const ohne = importiertes("open", null);
  const liste = [davor!, erster!, letzter!, danach!, ohne];
  expect(filterAngebote(liste, { von: "2026-07-01", bis: "2026-09-30" })).toEqual([erster, letzter]);
  expect(filterAngebote(liste, { bis: "2026-06-30" })).toEqual([davor]);
  expect(filterAngebote(liste, { status: "offen" })).toEqual(liste);
});

it("zählt eine Teillieferung noch zu „Zu liefern“", () => {
  const staende: DeliveryStatus[] = ["none", "partial", "complete"];
  expect(staende.filter((stand) => bestaetigungPasst(stand, "offen"))).toEqual(["none", "partial"]);
  expect(staende.filter((stand) => bestaetigungPasst(stand, "geliefert"))).toEqual(["complete"]);
});
