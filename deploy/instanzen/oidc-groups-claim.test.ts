import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { envWert } from "./env-datei.ts";
import { umgebung } from "./test-docker.ts";

let t: ReturnType<typeof umgebung>;
beforeEach(() => {
  t = umgebung();
  t.eingabe("geheim\n");
});
afterEach(() => t.aufraeumen());

const SSO = ["--oidc-issuer", "https://auth.example.de", "--oidc-client-id", "haben", "--oidc-client-secret-stdin"];

describe.each([
  { name: "firma1", aufruf: ["neu", "firma1", "firma1.example.de", "--sso"] },
  { name: "firmenportal", aufruf: ["portal", "portal.example.de"] },
])("--oidc-groups-claim für $name", ({ name, aufruf }) => {
  const env = () => readFileSync(join(t.basis, name, ".env"), "utf8");

  it.each(["roles", "https://auth.example.de/groups", "a".repeat(100)])("schreibt den Claim %s in die .env", async (claim) => {
    const r = await t.lauf(...aufruf, ...SSO, "--oidc-groups-claim", claim);
    expect(r.status, r.stderr).toBe(0);
    expect(env().split("\n")).toContain(`OIDC_GROUPS_CLAIM=${claim}`);
  });

  it("übernimmt mit eigenem Claim auch den gewählten Anzeigenamen", async () => {
    const r = await t.lauf(...aufruf, ...SSO, "--oidc-name", "Microsoft Entra ID", "--oidc-groups-claim", "roles");
    expect(r.status, r.stderr).toBe(0);
    expect(envWert(env(), "OIDC_DISPLAY_NAME")).toBe("Microsoft Entra ID");
  });

  it("lässt ohne die Option die Vorgabe groups der App gelten", async () => {
    const r = await t.lauf(...aufruf, ...SSO);
    expect(r.status, r.stderr).toBe(0);
    expect(envWert(env(), "OIDC_GROUPS_CLAIM")).toBeUndefined();
  });

  it("verlangt auch bei eigenem Claim den Issuer", async () => {
    const r = await t.lauf(...aufruf, "--oidc-client-id", "haben", "--oidc-client-secret-stdin", "--oidc-groups-claim", "roles");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("--oidc-issuer");
    expect(existsSync(t.basis)).toBe(false);
  });

  it.each(["realm_access.roles", "", "a".repeat(101), "zwei Namen"])("lehnt %j vor dem Anlegen ab", async (claim) => {
    const r = await t.lauf(...aufruf, ...SSO, "--oidc-groups-claim", claim);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("--oidc-groups-claim");
    expect(r.stderr).toContain("Claim");
    expect(t.docker.aufrufe).toEqual([]);
    expect(existsSync(t.basis)).toBe(false);
  });
});

it("lehnt --oidc-groups-claim bei neu ohne --sso ab", async () => {
  const r = await t.lauf("neu", "firma1", "firma1.example.de", "--oidc-groups-claim", "roles");
  expect(r.stderr).toContain("nur zusammen mit --sso");
  expect(existsSync(t.basis)).toBe(false);
});

it("nimmt den Claim nur beim Einrichten des Firmenportals und behält ihn beim Abgleich", async () => {
  const r = await t.lauf("portal", "portal.example.de", ...SSO, "--oidc-groups-claim", "roles");
  expect(r.status, r.stderr).toBe(0);
  expect((await t.lauf("portal", "--oidc-groups-claim", "groups")).stderr).toContain("beim ersten portal");
  expect((await t.lauf("portal")).status).toBe(0);
  expect(envWert(readFileSync(join(t.basis, "firmenportal", ".env"), "utf8"), "OIDC_GROUPS_CLAIM")).toBe("roles");
});

it("nennt beide erlaubten Aufrufe, wenn die Option bei update steht", async () => {
  const r = await t.lauf("update", "--oidc-groups-claim", "roles");
  expect(r.stderr).toContain("--oidc-groups-claim gilt nur für neu --sso und das erste portal");
  expect(t.docker.aufrufe).toEqual([]);
});
