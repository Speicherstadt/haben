import { describe, expect, it, vi } from "vitest";

/*
 * DATEV-Export über die API (#472), ohne Postgres: Meldet sevDesk beim Polling `failure: true`, muss der gemerkte Auftrag
 * für das Jahr verworfen werden, damit ein erneuter Versuch einen neuen Exportauftrag anlegt statt die gescheiterte jobId
 * wieder abzufragen.
 */

let jobNr = 0;
const createJobs: [string, string][] = [];
const hashJobs: string[] = [];

const LINK = "https://bucket.s3.eu-central-1.amazonaws.com/export.zip?X-Amz-Signature=abc";
const NAME = "BITTE-ENTPACKEN_Buchungsstapel_und_Belegbilder_1_1_20240101_bis_20241231.zip";
const fakeAnalyse = { filename: NAME, years: [2024], zipArchived: false, stacks: [], nurStapel: true };

class FakeSevdeskExportError extends Error {}

const fakeClient = {
  createDatevExportJob: async (start: string, end: string) => {
    createJobs.push([start, end]);
    jobNr += 1;
    return `job-${jobNr}`;
  },
  datevExportProgressHash: async (jobId: string) => {
    hashJobs.push(jobId);
    return `hash_${jobId}`;
  },
  datevExportProgress: async (hash: string) =>
    hash === "hash_job-1"
      ? { percent: 30, current: 30, errors: ["x"], total: 100, failure: true }
      : { percent: 100, current: 100, errors: [], total: 100, failure: false },
  datevExportDownloadInfo: async (jobId: string) => ({ jobId, link: LINK, filename: NAME }),
  datevExportDownload: async () => new Uint8Array([1, 2, 3]),
};

vi.mock("./sevdesk-zugang.ts", () => ({ sevdeskClient: async () => fakeClient }));
vi.mock("./sevdesk-export.ts", () => ({
  SevdeskExportError: FakeSevdeskExportError,
  analyseSevdeskExport: async () => fakeAnalyse,
}));

const { holeSevdeskDatevExport } = await import("./sevdesk-datev-api.ts");

describe("sevDesk: DATEV-Export über die API (Fehlschlag beim Polling)", () => {
  it("löscht den gemerkten Auftrag bei stand.failure, sodass der nächste Versuch einen neuen anlegt", async () => {
    const sleep = async () => {};

    await expect(holeSevdeskDatevExport(2024, { sleep })).rejects.toThrow(/Fehler beim Export.*von Hand hoch/);
    await expect(holeSevdeskDatevExport(2024, { sleep })).resolves.toEqual(fakeAnalyse);
    expect(createJobs).toEqual([
      ["2024-01-01", "2024-12-31"],
      ["2024-01-01", "2024-12-31"],
    ]);
    expect(hashJobs).toEqual(["job-1", "job-2"]);
  });
});
