/*
 * Nachgebauter Browser für die Skripte aus apps/web/public, die in der Konsole von Lexware Office oder FastBill laufen
 * (lexware-web.test.ts, fastbill-belege-skript.test.ts, fastbill-datev-skript.test.ts): Downloads über <a download> und URL.createObjectURL, Pausen über
 * setTimeout ohne echtes Warten.
 */

export interface Download {
  name: string;
  bytes: Uint8Array;
}

interface FakeEvent {
  stopPropagation(): void;
  preventDefault(): void;
}

/**
 * `globals` mit document, URL und setTimeout für runInConsole; `waits` sammelt die Wartezeiten, `downloads` die gespeicherten Dateien.
 * `modalDialog` stellt einen offenen modalen Dialog aus jQuery UI nach (FastBill, „DATEV Export anfordern“): Er verwirft am
 * Dokument jeden Klick, der von außerhalb des Dialogs dort ankommt.
 */
export function fakeBrowser({ modalDialog = false } = {}) {
  const blobs = new Map<string, Blob>();
  const reads: Promise<void>[] = [];
  const saved: Download[] = [];
  const waits: number[] = [];
  const document = {
    body: { appendChild: () => {} },
    createElement: () => ({
      href: "",
      download: "",
      listeners: [] as ((event: FakeEvent) => void)[],
      addEventListener(type: string, listener: (event: FakeEvent) => void) {
        if (type === "click") this.listeners.push(listener);
      },
      remove: () => {},
      click() {
        // Erst die Handler am Link, dann, wenn niemand das Hochblubbern stoppt, der am Dokument
        let stopped = false;
        let prevented = false;
        const event = { stopPropagation: () => (stopped = true), preventDefault: () => (prevented = true) };
        for (const listener of this.listeners) listener(event);
        if (!stopped && modalDialog) prevented = true;
        if (prevented) return;
        const download: Download = { name: this.download, bytes: new Uint8Array() };
        saved.push(download);
        reads.push(
          blobs
            .get(this.href)!
            .arrayBuffer()
            .then((b) => {
              download.bytes = new Uint8Array(b);
            }),
        );
      },
    }),
  };
  const createObjectURL = (blob: Blob) => {
    const key = `blob:${blobs.size}`;
    blobs.set(key, blob);
    return key;
  };
  // new URL(…) bleibt wie im Browser; nur die Blob-Adressen sind nachgebaut
  const url = new Proxy(URL, {
    get: (target, key) => (key === "createObjectURL" ? createObjectURL : key === "revokeObjectURL" ? () => {} : Reflect.get(target, key)),
  });
  const setTimeout = (fn: () => void, ms = 0) => {
    waits.push(ms);
    setImmediate(fn);
  };
  const downloads = async () => {
    await Promise.all(reads);
    return saved;
  };
  return { globals: { document, URL: url, setTimeout }, waits, downloads };
}

/** Führt Quelltext aus wie in der Konsole, mit `globals` statt der Namen des Browsers; gibt zurück, was der Text zurückgibt */
export function runInConsole(source: string, globals: Record<string, unknown>): unknown {
  const run = new Function(...Object.keys(globals), source) as (...args: unknown[]) => unknown;
  return run(...Object.values(globals));
}
