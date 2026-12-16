import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const lesen = (pfad: string) => readFileSync(new URL(pfad, import.meta.url), "utf8");

/*
 * Ob ein Test-Restore fällig ist, entscheidet das Backup-Image nach lastRestoreCheck in $BACKUP_STATE/status.json
 * (Speicherstadt/bausteine, images/backup/bin/backup.sh, letzter_test_restore). Fehlt die Datei, läuft er. Die Quadlets
 * starten je Lauf von haben-backup.timer einen neuen Container: Ohne Volume unter BACKUP_STATE fehlt sie bei jedem Lauf,
 * und der Test-Restore liefe täglich statt alle RESTORE_CHECK_DAYS Tage (docs/installation-backup.md, Tabelle oben).
 */
describe("Zustand des Backups", () => {
  it("übersteht bei den Quadlets den Lauf in einem Volume, damit RESTORE_CHECK_DAYS gilt", () => {
    const zustand = /\bBACKUP_STATE=(\S+)/.exec(lesen("./Containerfile"))?.[1];
    expect(zustand).toBe("/var/lib/haben-backup");
    const volumes = [...lesen("../quadlet/haben-backup.container").matchAll(/^Volume=([^:\s]+):([^:\s]+)/gm)].map(([, quelle, ziel]) => ({
      quelle,
      ziel,
    }));
    // Ein benanntes Volume (kein Pfad auf dem Host), schreibbar
    expect(volumes.filter((v) => v.ziel === zustand && !v.quelle.startsWith("/") && !v.quelle.startsWith("%"))).toHaveLength(1);
    expect(lesen("../quadlet/haben-backup.container")).not.toMatch(new RegExp(`^Volume=[^\\n]*:${zustand}:ro`, "m"));
  });
});
