import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * release.ts gegen ein echtes Git-Repository und ein nachgebautes GitHub: Wessen nachträgliches `Umgesetzt` zählt?
 * Jeder Pull Request hat im Commit `Refs #10` und in der heutigen Beschreibung `Umgesetzt #10`.
 */

describe("release.ts: nachträgliches Umgesetzt", () => {
  let ordner: string;
  const argv = process.argv;
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", env: process.env });

  beforeEach(() => {
    ordner = mkdtempSync(join(tmpdir(), "board-schreibrecht-"));
    vi.stubEnv("GIT_DIR", join(ordner, ".git"));
    vi.stubEnv("GIT_WORK_TREE", ordner);
    vi.stubEnv("GITHUB_TOKEN", "github-token");
    vi.stubEnv("GITHUB_REPOSITORY", "o/r");
    for (const wer of ["AUTHOR", "COMMITTER"]) {
      vi.stubEnv(`GIT_${wer}_NAME`, "Test");
      vi.stubEnv(`GIT_${wer}_EMAIL`, "test@example.org");
    }
    git("init", "--quiet");
    const leer = ["-c", "commit.gpgSign=false", "commit", "--quiet", "--allow-empty", "-m"];
    git(...leer, "Anfang");
    git("-c", "tag.gpgSign=false", "tag", "v0.1.0");
    git(...leer, "Bank: Umsätze (#1)\n\nRefs #10");
    git("-c", "tag.gpgSign=false", "tag", "v0.2.0");
  });

  afterEach(() => {
    process.argv = argv;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(ordner, { recursive: true, force: true });
  });

  /** Lässt das Release laufen; `recht` ist die Antwort von GitHub auf die Frage nach dem Recht des Autors */
  async function release(recht: Response) {
    const geschlossen: number[] = [];
    const log: string[] = [];
    vi.spyOn(console, "log").mockImplementation((text) => void log.push(text));
    vi.stubGlobal("fetch", async (eingabe: string, init: RequestInit = {}) => {
      const was = `${init.method ?? "GET"} ${new URL(eingabe).pathname}`;
      if (was === "GET /repos/o/r/issues/1") return Response.json({ state: "closed", body: "Umgesetzt #10", user: { login: "autor" }, pull_request: {} });
      if (was === "GET /repos/o/r/collaborators/autor/permission") return recht;
      // Auch wer nur lesen darf, ist hier Collaborator
      if (was === "GET /repos/o/r/collaborators/autor") return new Response(null, { status: 204 });
      if (was === "GET /repos/o/r/issues/10") return Response.json({ state: "open" });
      if (was === "POST /repos/o/r/issues/10/comments") return Response.json({ id: 1 });
      if (was === "PATCH /repos/o/r/issues/10") {
        geschlossen.push(10);
        return Response.json({});
      }
      throw new Error(`Unerwartete Anfrage: ${was}`);
    });
    process.argv = ["bun", "release.ts", "v0.2.0"];
    vi.resetModules();
    await import("./release.ts");
    return { geschlossen, log: log.join("\n") };
  }

  it.each(["admin", "write"])("zählt vom Autor mit Recht %s", async (permission) => {
    expect((await release(Response.json({ permission }))).geschlossen).toEqual([10]);
  });

  it.each(["read", "none"])("Angriff: zählt nicht vom Autor mit Recht %s", async (permission) => {
    const { geschlossen, log } = await release(Response.json({ permission }));
    expect(geschlossen).toEqual([]);
    expect(log).toContain("#1: Autor ohne Schreibrecht");
  });

  it("zählt nicht und sagt es im Log, wenn das Recht nicht lesbar ist", async () => {
    const { geschlossen, log } = await release(new Response("Forbidden", { status: 403 }));
    expect(geschlossen).toEqual([]);
    expect(log).toContain("#1: Beschreibung oder Recht des Autors nicht lesbar");
  });
});
