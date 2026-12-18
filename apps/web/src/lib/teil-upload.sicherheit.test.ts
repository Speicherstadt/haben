import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/*
 * Sicherheitsprüfung zu #3462: Die Middleware löst Verweise für jedes angemeldete Konto auf, bevor die Funktion die
 * Rolle prüft. Was sie dabei mit dem Formular tut, darf ein Konto mit Lesezugriff nicht teuer machen: Der Server
 * beantwortet alle Anfragen in einem Thread.
 */

let dir = "";
vi.mock("../server/env.ts", () => ({ env: () => ({ DOCUMENTS_DIR: dir }) }));
const sessionUser = vi.hoisted(() => vi.fn());
vi.mock("../server/rollen.ts", () => ({ sessionUser }));
vi.mock("@tanstack/react-start/server", () => ({ getRequestHeaders: () => new Headers() }));

const { teilUploadMiddleware } = await import("./teil-upload.ts");
// Die Middleware lädt die Ablage erst beim Aufruf; vorab geladen, misst der Test nur ihre Arbeit am Formular
await import("../server/teil-upload.ts");
type Server = (args: { data: unknown; next: () => Promise<unknown> }) => Promise<unknown>;
const server = teilUploadMiddleware.options.server as unknown as Server;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "teil-upload-sicherheit-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it("Angriff: ein Konto mit Lesezugriff hält den Server mit vielen Feldern und einem Verweis nicht auf", async () => {
  sessionUser.mockResolvedValue({ id: "steuerberatung", role: "steuerberatung" });
  // Ein Verweis, damit die Middleware das Formular auflöst, dahinter 100 000 Felder mit verschiedenen Namen: 5 MB mit
  // kurzer Grenze. Der mitgelieferte Caddy lässt für angemeldete Konten 50 MB durch, knapp 900 000 solche Felder.
  const teile = [`--b\r\nContent-Disposition: form-data; name="files"; filename="haben-teil-upload-${randomUUID()}"\r\n\r\n\r\n`];
  for (let i = 0; i < 100_000; i++) teile.push(`--b\r\nContent-Disposition: form-data; name="${i}"\r\n\r\n\r\n`);
  teile.push("--b--\r\n");
  const anfrage = new Request("https://haben.example.de/_serverFn/x", {
    method: "POST",
    headers: { "content-type": "multipart/form-data; boundary=b" },
    body: teile.join(""),
  });
  const form = await anfrage.formData();
  const next = vi.fn();

  const start = performance.now();
  await expect(server({ data: form, next })).rejects.toBeDefined();
  const dauer = Math.round(performance.now() - start);

  expect(next).not.toHaveBeenCalled();
  expect(dauer).toBeLessThan(1000);
}, 120_000);
