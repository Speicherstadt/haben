import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RCLONE_CONFIG, rcloneAbschnitt, zielHerkunft } from "./backup-ziel.ts";

describe("rcloneAbschnitt", () => {
  it("liest den Abschnitt vor Pfad und Parametern", () => {
    expect(rcloneAbschnitt("rclone:onedrive:haben")).toBe("onedrive");
    expect(rcloneAbschnitt("rclone:fern,pass=GEHEIM:haben")).toBe("fern");
  });

  it("Verbindungszeichenkette braucht keine Datei", () => {
    expect(rcloneAbschnitt("rclone::webdav:haben")).toBe("");
    expect(rcloneAbschnitt("rclone::sftp,host=backup.example:haben")).toBe("");
  });

  it("ohne rclone gibt es keinen Abschnitt", () => {
    for (const repository of ["/backups", "sftp:backup.example:/srv/restic", "s3:https://fsn1.example/bucket/haben", "rest:https://backup.example/haben"])
      expect(rcloneAbschnitt(repository), repository).toBeNull();
  });

  // Wie rclone_ziel_abschnitt im Backup-Image (Speicherstadt/bausteine, images/backup/bin/restic-ziel.sh): der Name reicht
  // bis zum ersten Komma oder Doppelpunkt
  it("nimmt den Namen bis zum ersten Komma oder Doppelpunkt", () => {
    expect(rcloneAbschnitt("rclone:webdav,vendor=nextcloud:haben")).toBe("webdav");
    expect(rcloneAbschnitt("rclone:")).toBe("");
  });
});

describe("zielHerkunft", () => {
  it("Abschnitt aus der Datei", () => {
    expect(zielHerkunft({ repository: "rclone:onedrive:haben", local: false })).toEqual({ art: "datei", abschnitt: "onedrive" });
  });

  it("Verbindungszeichenkette im Ziel", () => {
    expect(zielHerkunft({ repository: "rclone::webdav:haben", local: false })).toEqual({ art: "verbindungszeichenkette" });
  });

  it("Verzeichnis im Backup-Container", () => {
    expect(zielHerkunft({ repository: "/backups", local: true })).toEqual({ art: "verzeichnis" });
  });

  // rclone erlaubt Leerzeichen im Abschnitt ([mein backup]); der Name bleibt deshalb stehen
  it("Abschnitt mit Leerzeichen bleibt ein Name", () => {
    expect(zielHerkunft({ repository: "rclone:mein backup:haben", local: false })).toEqual({ art: "datei", abschnitt: "mein backup" });
  });

  it("Ziel von außen als RESTIC_REPOSITORY", () => {
    expect(zielHerkunft({ repository: "sftp:backup.example:/srv/restic/haben", local: false })).toEqual({ art: "eingetragen" });
  });
});

describe("RCLONE_CONFIG", () => {
  // Das Backup-Image sucht die Datei unter RCLONE_CONFIG; Habens Containerfile setzt die Variable auf diesen Pfad
  it("ist der Pfad, den Habens Backup-Image setzt", () => {
    const containerfile = readFileSync(new URL("../../../../deploy/backup/Containerfile", import.meta.url), "utf8");
    expect(containerfile).toMatch(new RegExp(`\\bRCLONE_CONFIG=${RCLONE_CONFIG.datei.replaceAll("/", "\\/")}\\b`));
    expect(RCLONE_CONFIG).toEqual({ variable: "RCLONE_CONFIG", datei: "/var/lib/haben-backup/rclone.conf" });
  });
});
