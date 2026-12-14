import { describe, expect, it } from "vitest";
import { review } from "./review.ts";

const anna = { login: "anna" };
const bea = { login: "bea" };
const autor = { login: "autor" };
const tristan = { login: "firsttris" };
const head = "a".repeat(40);
const pr = {
  state: "OPEN",
  isDraft: false,
  mergeable: "MERGEABLE",
  author: autor,
  assignees: [anna],
  headRefOid: head,
  statusCheckRollup: [{ status: "COMPLETED", conclusion: "SUCCESS" }],
  reviewRequests: [],
  reviews: [],
};
const uebernehmen = ["uebernehmen", "42"];
const freigabe = ["freigabe", "42", head];

function github(vorher = {}, nachher = vorher, login = "anna", recht = "WRITE") {
  const aenderungen: string[][] = [];
  function gh(...args: string[]) {
    if (args[0] === "api" && args[1] === "user") return login;
    if (args[0] === "repo" && args[1] === "view") return recht;
    if (args[0] === "pr" && args[1] === "view") return JSON.stringify({ ...pr, ...(aenderungen.length ? nachher : vorher) });
    aenderungen.push(args);
    return "";
  }
  return { gh, aenderungen };
}

describe("Review übernehmen", () => {
  const zuweisung = ["api", "repos/Speicherstadt/haben/issues/42/assignees"];

  it("ergänzt nur das eigene Konto, auch wenn der Autor schon eingetragen ist", () => {
    const { gh, aenderungen } = github({ assignees: [autor] }, { assignees: [autor, anna] });
    review(uebernehmen, gh);
    expect(aenderungen).toEqual([[...zuweisung, "-X", "POST", "-f", "assignees[]=anna", "--silent"]]);
  });

  it("erkennt eine eigene laufende Prüfung ohne zweite Zuweisung", () => {
    const { gh, aenderungen } = github();
    expect(review(uebernehmen, gh)).toContain("bereits");
    expect(aenderungen).toEqual([]);
  });

  it.each([[bea], [anna, bea]])("hält bei fremder Zuweisung an und lässt bestehende Zuweisungen stehen (%j)", (...assignees) => {
    const { gh, aenderungen } = github({ assignees });
    expect(() => review(uebernehmen, gh)).toThrow("@bea");
    expect(aenderungen).toEqual([]);
  });

  it("nimmt bei gleichzeitiger Übernahme nur die eigene neue Zuweisung zurück", () => {
    const { gh, aenderungen } = github({ assignees: [] }, { assignees: [anna, bea] });
    expect(() => review(uebernehmen, gh)).toThrow("@bea");
    expect(aenderungen).toEqual(["POST", "DELETE"].map((art) => [...zuweisung, "-X", art, "-f", "assignees[]=anna", "--silent"]));
  });

  it("startet keine Prüfung, wenn GitHub die Zuweisung ignoriert", () => {
    const { gh } = github({ assignees: [] });
    expect(() => review(uebernehmen, gh)).toThrow(/Zuweisung/);
  });

  it.each([{ isDraft: true }, { state: "CLOSED" }, { author: anna }])("überspringt %j", (daten) => {
    const { gh, aenderungen } = github({ ...daten, assignees: [] });
    expect(() => review(uebernehmen, gh)).toThrow();
    expect(aenderungen).toEqual([]);
  });

  it("schreibt ohne Schreibrecht nichts", () => {
    const { gh, aenderungen } = github({ assignees: [] }, {}, "anna", "READ");
    expect(() => review(uebernehmen, gh)).toThrow(/Schreibrecht/);
    expect(aenderungen).toEqual([]);
  });
});

describe("Fachliche Freigabe", () => {
  it("fragt Tristan als Reviewer für den geprüften Stand an, auch nach einem früheren OK auf einem anderen Stand", () => {
    const alt = { author: tristan, state: "APPROVED", commit: { oid: "b".repeat(40) } };
    const { gh, aenderungen } = github({ reviews: [alt], reviewRequests: [bea] }, { reviewRequests: [bea, tristan] });
    review(freigabe, gh);
    expect(aenderungen).toEqual([["pr", "edit", "42", "--repo", "Speicherstadt/haben", "--add-reviewer", "firsttris"]]);
  });

  it.each([
    { reviewRequests: [tristan] },
    { reviews: [{ author: tristan, state: "APPROVED", commit: { oid: head } }] },
    { reviews: [{ author: tristan, state: "CHANGES_REQUESTED", commit: { oid: head } }] },
    { author: tristan },
  ])("vermeidet doppelte oder unmögliche Anfragen (%j)", (daten) => {
    const { gh, aenderungen } = github(daten);
    review(freigabe, gh);
    expect(aenderungen).toEqual([]);
  });

  it("fragt Tristan bei seiner eigenen Prüfung direkt", () => {
    const { gh, aenderungen } = github({ assignees: [tristan] }, {}, "firsttris");
    expect(review(freigabe, gh)).toContain("direkt");
    expect(aenderungen).toEqual([]);
  });

  it.each([
    { headRefOid: "b".repeat(40) },
    { statusCheckRollup: [] },
    { statusCheckRollup: [{ status: "IN_PROGRESS" }] },
    { statusCheckRollup: [{ status: "COMPLETED", conclusion: "SKIPPED" }] },
    { statusCheckRollup: [{ status: "COMPLETED", conclusion: "FAILURE" }] },
    { mergeable: "CONFLICTING" },
    { assignees: [] },
    { assignees: [anna, bea] },
    { isDraft: true },
  ])("fordert bei offenem Hindernis kein Review an (%j)", (daten) => {
    const { gh, aenderungen } = github(daten);
    expect(() => review(freigabe, gh)).toThrow();
    expect(aenderungen).toEqual([]);
  });

  it("meldet eine nicht bestätigte Anfrage", () => {
    const { gh } = github();
    expect(() => review(freigabe, gh)).toThrow(/Anfrage/);
  });

  it("meldet einen neuen Commit während der Anfrage, ohne die Anfrage zu wiederholen", () => {
    const { gh, aenderungen } = github({}, { headRefOid: "c".repeat(40), reviewRequests: [tristan] });
    expect(() => review(freigabe, gh)).toThrow(/Anfrage/);
    expect(aenderungen).toHaveLength(1);
  });
});
