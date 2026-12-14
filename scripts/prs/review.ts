import { execFileSync } from "node:child_process";
import { ci, MAINTAINER, maintainerAngefragt, type PullRequest, pruefende, REPO } from "./regel.ts";

type Gh = (...args: string[]) => string;
type Stand = Pick<PullRequest, "author" | "assignees" | "isDraft" | "headRefOid" | "statusCheckRollup" | "mergeable" | "reviewRequests"> & {
  state: string;
  reviews: { author: { login: string }; state: string; commit: { oid: string } }[];
};

function hindernis(pr: Stand, ich: string): string | undefined {
  if (pr.state !== "OPEN" || pr.isDraft) return "Der Pull Request ist geschlossen oder ein Entwurf.";
  if (pr.author.login === ich) return "Eigener Pull Request, keine Zuweisung für die Selbstprüfung.";
  const andere = pruefende(pr).filter((login) => login !== ich);
  if (andere.length) return `Prüfung läuft bei @${andere.join(", @")}.`;
}

function uebernehmen(gh: Gh, nr: string, ich: string, lesen: () => Stand): string {
  // POST ergänzt, ohne zwischenzeitlich eingetragene Personen zu ersetzen. GitHub kann eine Zuweisung still ignorieren.
  // https://docs.github.com/en/rest/issues/assignees#add-assignees-to-an-issue
  const zuweisung = (methode: "POST" | "DELETE") => gh("api", `repos/${REPO}/issues/${nr}/assignees`, "-X", methode, "-f", `assignees[]=${ich}`, "--silent");
  zuweisung("POST");
  const danach = lesen();
  const stop = hindernis(danach, ich);
  const zugewiesen = pruefende(danach).includes(ich);
  if (stop && zugewiesen) zuweisung("DELETE");
  if (stop) throw new Error(stop);
  if (!zugewiesen) throw new Error("GitHub hat die Zuweisung nicht bestätigt. Prüfung auslassen.");
  return `@${ich} übernimmt die Prüfung.`;
}

function freigabe(gh: Gh, nr: string, ich: string, pr: Stand, head: string, lesen: () => Stand): string {
  if (pr.headRefOid !== head || ci(pr.statusCheckRollup).ci !== "grün") throw new Error("Stand geändert oder CI nicht grün. Erneut prüfen.");
  if (pr.mergeable !== "MERGEABLE") throw new Error("Ein konfliktfreier Merge ist noch nicht bestätigt.");
  if (ich === MAINTAINER || pr.author.login === MAINTAINER) return "Tristan direkt um das fachliche OK bitten.";
  if (maintainerAngefragt(pr)) return `Review von @${MAINTAINER} bereits angefragt.`;
  const urteil = pr.reviews.findLast((r) => r.author.login === MAINTAINER && r.commit.oid === head && ["APPROVED", "CHANGES_REQUESTED"].includes(r.state));
  if (urteil) return `Review von @${MAINTAINER} liegt für diesen Stand vor (${urteil.state}). Bitte auswerten.`;
  gh("pr", "edit", nr, "--repo", REPO, "--add-reviewer", MAINTAINER);
  const danach = lesen();
  if (danach.headRefOid !== head || !maintainerAngefragt(danach)) throw new Error("Review-Anfrage für den geprüften Stand nicht bestätigt. PR prüfen.");
  return `Review von @${MAINTAINER} angefragt. Auf das fachliche OK warten.`;
}

export function review(args: string[], gh: Gh): string {
  const [aktion, nr, head] = args;
  const korrekt = (aktion === "uebernehmen" && args.length === 2) || (aktion === "freigabe" && args.length === 3 && /^[a-f0-9]{40}$/.test(head ?? ""));
  if (!korrekt || !nr || !/^[1-9]\d*$/.test(nr)) throw new Error("Aufruf mit uebernehmen <nr> oder freigabe <nr> <head-sha>");
  const ich = gh("api", "user", "--jq", ".login").trim();
  const recht = gh("repo", "view", REPO, "--json", "viewerPermission", "--jq", ".viewerPermission").trim();
  if (!ich || !["WRITE", "MAINTAIN", "ADMIN"].includes(recht)) throw new Error(`Kein Schreibrecht in ${REPO}.`);
  const felder = "state,isDraft,author,assignees,headRefOid,mergeable,statusCheckRollup,reviewRequests,reviews";
  const lesen = (): Stand => JSON.parse(gh("pr", "view", nr, "--repo", REPO, "--json", felder));
  const pr = lesen();
  const stop = hindernis(pr, ich);
  if (stop) throw new Error(stop);
  const zugewiesen = pruefende(pr).includes(ich);
  if (head) {
    if (!zugewiesen) throw new Error("Keine eigene Zuweisung für die fachliche Freigabe.");
    return freigabe(gh, nr, ich, pr, head, lesen);
  }
  if (zugewiesen) return `@${ich} prüft bereits. Nur die laufende Prüfung fortsetzen.`;
  return uebernehmen(gh, nr, ich, lesen);
}

if (import.meta.main) {
  try {
    console.log(review(process.argv.slice(2), (...args) => execFileSync("gh", args, { encoding: "utf8" })));
  } catch (fehler) {
    console.error(fehler instanceof Error ? fehler.message : fehler);
    process.exitCode = 1;
  }
}
