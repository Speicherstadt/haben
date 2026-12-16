/*
 * DATEV-Buchungsstapel aus FastBill für den Umzug nach Haben, ein Stapel je Jahr.
 *
 * FastBill erzeugt den Buchungsstapel unter Import & Export › „Buchungen im DATEV-Format“ nur für einen Zeitraum, den man
 * im Kalender Monat für Monat zurückblättert. Das Skript schickt das Exportformular für jedes Jahr selbst ab, wie es der
 * Knopf „Weiter“ tut, und ändert in FastBill nichts. Haben setzt beim Kopieren unten die Jahre ein, für die noch kein
 * Buchungsstapel im Archiv liegt.
 *
 * Ausführen: In my.fastbill.com anmelden, auf einer beliebigen Seite die Entwicklerwerkzeuge öffnen (F12), in der Konsole
 * dieses Skript einfügen und mit Enter starten. Es lädt eine ZIP-Datei herunter, die du in Haben unter
 * Archiv › Umzug › Umzug aus FastBill in Schritt 4 hochlädst.
 *
 * Inhalt der ZIP-Datei:
 *   manifest.json     Format, Version, Zeitpunkt und je Jahr: Datei und Zahl der Buchungen, 0 Buchungen oder FastBills Meldung
 *   EXTF_….csv        ein Buchungsstapel je Jahr mit Buchungen, unverändert, wie FastBill ihn liefert
 */
{
  // Ein Block statt einer Funktion um alles, wie in fastbill-belege.js: Die Hilfen bleiben lokal, auch wenn man das Skript
  // zweimal einfügt. Der Kommentar oben muss vor der Klammer bleiben: Safari setzt eine Eingabe, die mit { beginnt und mit }
  // endet, ungeprüft in runde Klammern (WebKit, RuntimeManager.wrapLiteralExpression)
  const FORMAT = "haben-fastbill-datev";
  const VERSION = 1;
  const PAUSE_MS = 1000;
  /** FastBill antwortet bei einzelnen Jahren gelegentlich mit einer Fehlerseite statt der Datei; meist klappt es beim nächsten Versuch */
  const RETRY_MS = [5000, 15000];
  /**
   * Seite „Buchungen im DATEV-Format“ (Einstellungen › Buchhaltung mit dem Exportdialog), auf die unter Import & Export der
   * Knopf weiterleitet. Das s= hängt weder an Sitzung noch Konto: Es war an mehreren Tagen und in zwei Browsern gleich, und
   * Fremdprojekte tragen für andere Seiten feste s=-Werte ein (invoiceradar/plugins, plugins/fastbill.json).
   */
  const EXPORT_PAGE = "https://my.fastbill.com/index.php?s=igRSeBR7eUefL_NIo6X5PyoQFaiamDpDvkATdgED89s";

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const log = (...args) => console.log("[Haben-FastBill-DATEV]", ...args);
  const encoder = new TextEncoder();

  /** Fehler, bei dem ein weiterer Versuch nichts ändert (abgemeldet, falsche Seite): Das Skript bricht ab */
  const fatal = (message) => Object.assign(new Error(message), { fatal: true });

  // ------------------------------------------------------------------ FastBill

  /** Lesbare Meldung aus einer HTML-Antwort von FastBill: Fehlerkasten, sonst Überschrift, sonst Titel */
  const messageOf = (html) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const box = [...doc.querySelectorAll("[class*=error], [class*=alert], [class*=notice], [class*=message]")]
      .map((element) => element.textContent.replace(/\s+/g, " ").trim())
      .find((text) => text.length > 3 && text.length < 300);
    const text = box || doc.querySelector("h1, h2")?.textContent.replace(/\s+/g, " ").trim() || doc.title || "";
    return text ? `FastBill meldet: „${text.slice(0, 200)}“` : "ohne erkennbare Meldung";
  };

  /**
   * Lädt die Exportseite neu und liest daraus Formular und Token: Das Token gilt womöglich nur einmal, und die Adresse des
   * Formulars trägt einen Parameter, den FastBill vergibt.
   */
  const exportForm = async (page) => {
    // Ein Netzfehler oder eine Fehlerseite ist oft gleich vorbei: ein gewöhnlicher Fehlversuch, den exportWithRetries wiederholt
    const response = await fetch(page, { credentials: "same-origin", redirect: "manual" }).catch((error) => {
      throw new Error(`Die Exportseite lädt nicht (${error.message})`);
    });
    // Abgelaufene Anmeldung: FastBill leitet auf die Anmeldung einer anderen Domain um, fetch endet dann ohne lesbare Antwort
    if (response.type === "opaqueredirect") {
      throw fatal("Die Anmeldung bei FastBill ist abgelaufen. Neu anmelden und das Skript in Haben neu kopieren.");
    }
    if (!response.ok) throw new Error(`Die Exportseite lädt nicht (HTTP ${response.status})`);
    const html = await response.text();
    const form = new DOMParser().parseFromString(html, "text/html").getElementById("DatevFormatExport_start")?.form;
    const token = /CSRF_Token\s*=\s*'([^']+)'/.exec(html)?.[1];
    if (!form || !token) {
      throw fatal("Auf der Seite „Buchungen im DATEV-Format“ fehlen Formular oder Token. Bist du noch angemeldet? Sonst hat FastBill die Seite geändert.");
    }
    const field = (name) => form.elements.namedItem(name)?.value ?? "";
    return { action: new URL(form.getAttribute("action"), page), field, token };
  };

  /** Ein Versuch für ein Jahr: Dateiname und Inhalt, sonst ein Fehler mit FastBills Antwort */
  const exportYear = async (page, year) => {
    const { action, field, token } = await exportForm(page);
    const body = new URLSearchParams({
      datev_client_number: field("datev_client_number"),
      datev_consultant_number: field("datev_consultant_number"),
      start: `01.01.${year}`,
      end: `31.12.${year}`,
      allocationTypes: "all",
      bankAccountId: field("bankAccountId"),
      CSRF_Token: token,
      datev_download_cookie: String(Math.floor(Math.random() * 10000)),
    });
    const response = await fetch(action, { method: "POST", body, credentials: "same-origin" });
    const disposition = response.headers.get("content-disposition") ?? "";
    if (!/attachment/i.test(disposition)) {
      const type = response.headers.get("content-type") ?? "";
      // Nur die Meldung, nicht die Seite: Sie trüge Token und Sitzung in die ZIP
      const text = await response.text();
      throw new Error(`keine Datei erhalten (HTTP ${response.status}), ${type.includes("html") ? messageOf(text) : `Antwort ${type}`}`);
    }
    const name = /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? `EXTF_${year}.csv`;
    return { name, bytes: new Uint8Array(await response.arrayBuffer()) };
  };

  /** Ein Jahr mit bis zu drei Versuchen; wirft nur bei einem Fehler, nach dem das Skript abbricht */
  const exportWithRetries = async (page, year) => {
    let error = null;
    for (let attempt = 0; attempt <= RETRY_MS.length; attempt++) {
      if (attempt > 0) {
        log(`${year}: Versuch ${attempt + 1} in ${RETRY_MS[attempt - 1] / 1000} s …`);
        await sleep(RETRY_MS[attempt - 1]);
      }
      try {
        return { file: await exportYear(page, year) };
      } catch (caught) {
        if (caught.fatal) throw caught;
        error = caught;
        console.warn(`[Haben-FastBill-DATEV] ${year}: ${caught.message}`);
      }
    }
    return { error };
  };

  /** Buchungen im Stapel: Zeile 1 ist der DATEV-Kopf, Zeile 2 die Spaltennamen, danach je Zeile eine Buchung */
  const bookingCount = (bytes) =>
    Math.max(
      new TextDecoder("windows-1252")
        .decode(bytes)
        .split(/\r?\n/)
        .filter((line) => line.trim()).length - 2,
      0,
    );

  // ------------------------------------------------------------------ ZIP (ohne Kompression, wie fastbill-belege.js)

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();

  const crc32 = (bytes) => {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  /** ZIP-Datei aus den Einträgen (Methode „stored“, Dateinamen in UTF-8), jeder Eintrag mit Datum und Uhrzeit des Laufs */
  const zip = (entries, now = new Date()) => {
    const chunks = [];
    const central = [];
    let offset = 0;
    // Format von MS-DOS, Ortszeit; ohne stünde jeder Eintrag auf dem 30.11.1979
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const header = (size) => {
      const buffer = new Uint8Array(size);
      return { buffer, view: new DataView(buffer.buffer) };
    };
    for (const { name, bytes } of entries) {
      const nameBytes = encoder.encode(name);
      const crc = crc32(bytes);
      const local = header(30 + nameBytes.length);
      local.view.setUint32(0, 0x04034b50, true);
      local.view.setUint16(4, 20, true);
      local.view.setUint16(6, 0x0800, true);
      local.view.setUint16(10, time, true);
      local.view.setUint16(12, date, true);
      local.view.setUint32(14, crc, true);
      local.view.setUint32(18, bytes.length, true);
      local.view.setUint32(22, bytes.length, true);
      local.view.setUint16(26, nameBytes.length, true);
      local.buffer.set(nameBytes, 30);
      const entry = header(46 + nameBytes.length);
      entry.view.setUint32(0, 0x02014b50, true);
      entry.view.setUint16(4, 20, true);
      entry.view.setUint16(6, 20, true);
      entry.view.setUint16(8, 0x0800, true);
      entry.view.setUint16(12, time, true);
      entry.view.setUint16(14, date, true);
      entry.view.setUint32(16, crc, true);
      entry.view.setUint32(20, bytes.length, true);
      entry.view.setUint32(24, bytes.length, true);
      entry.view.setUint16(28, nameBytes.length, true);
      entry.view.setUint32(42, offset, true);
      entry.buffer.set(nameBytes, 46);
      chunks.push(local.buffer, bytes);
      central.push(entry.buffer);
      offset += local.buffer.length + bytes.length;
    }
    const end = header(22);
    end.view.setUint32(0, 0x06054b50, true);
    end.view.setUint16(8, central.length, true);
    end.view.setUint16(10, central.length, true);
    end.view.setUint32(
      12,
      central.reduce((sum, c) => sum + c.length, 0),
      true,
    );
    end.view.setUint32(16, offset, true);
    return new Blob([...chunks, ...central, end.buffer], { type: "application/zip" });
  };

  const download = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    // Ist der Dialog „DATEV Export anfordern“ offen, verwirft jQuery UI am Dokument jeden Klick von außerhalb des Dialogs und
    // damit den Download; der Klick bleibt deshalb beim Link
    link.addEventListener("click", (event) => event.stopPropagation());
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  // ------------------------------------------------------------------ Ablauf

  /** Bricht ab, wenn das Skript nicht in FastBill läuft oder Haben die Jahre nicht eingesetzt hat */
  const checkSetup = (JAHRE) => {
    if (location.hostname !== "my.fastbill.com") {
      throw new Error("Bitte in my.fastbill.com ausführen, angemeldet; die Seite ist egal.");
    }
    if (!Array.isArray(JAHRE) || JAHRE.length === 0) {
      throw new Error("Die Liste der Jahre ist leer. Kopiere das Skript in Haben über „Skript kopieren“, nicht aus der Datei.");
    }
  };

  /**
   * Exportiert jedes Jahr; gibt die Stapel und das Protokoll fürs Manifest zurück. Bricht es ab, etwa weil die Anmeldung
   * abläuft, bleibt, was bis dahin da ist; die übrigen Jahre fehlen in Haben dann weiter.
   */
  const exportYears = async (JAHRE) => {
    const page = EXPORT_PAGE;
    const files = [];
    const years = [];
    for (const year of JAHRE) {
      let result;
      try {
        result = await exportWithRetries(page, year);
      } catch (error) {
        console.error(`[Haben-FastBill-DATEV] Abgebrochen bei ${year}: ${error.message}`);
        break;
      }
      const { file, error } = result;
      if (error) {
        years.push({ jahr: year, fehler: error.message });
        console.error(`[Haben-FastBill-DATEV] ${year}: nach ${RETRY_MS.length + 1} Versuchen aufgegeben.`);
      } else {
        const count = bookingCount(file.bytes);
        // Gleicher Name wie ein Stapel davor: Das Jahr davor, sonst überschriebe der eine Eintrag der ZIP den anderen
        if (files.some((f) => f.name === file.name)) file.name = `${year}_${file.name}`;
        // Ein Jahr ohne Buchungen liefert FastBill als Stapel nur mit Kopf und Spaltennamen; Haben nähme ihn nicht an
        if (count > 0) files.push(file);
        years.push(count > 0 ? { jahr: year, datei: file.name, buchungen: count } : { jahr: year, buchungen: 0 });
        log(`${year}: ${count > 0 ? `${count} Buchungen` : "keine Buchungen"}`);
      }
      await sleep(PAUSE_MS);
    }
    return { files, years };
  };

  (async (JAHRE) => {
    checkSetup(JAHRE);
    log(`Exportiere ${JAHRE.join(", ")} …`);
    const { files, years } = await exportYears(JAHRE);
    if (years.length === 0) return;
    const createdAt = new Date().toISOString();
    const manifest = { format: FORMAT, version: VERSION, createdAt, jahre: years };
    const name = `fastbill-datev-${createdAt.slice(0, 10)}.zip`;
    download(zip([{ name: "manifest.json", bytes: encoder.encode(JSON.stringify(manifest, null, 2)) }, ...files]), name);
    log(`Fertig: ${name} mit ${files.length} Buchungsstapeln. Lade die Datei in Haben hoch.`);
    const failed = years.filter((y) => y.fehler).map((y) => y.jahr);
    if (failed.length) console.error(`[Haben-FastBill-DATEV] Fehlgeschlagen: ${failed.join(", ")}. Nach dem Hochladen das Skript in Haben neu kopieren.`);
  })(/*HABEN_JAHRE*/ []);
}
