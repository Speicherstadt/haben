/*
 * Instanzstatus: der Befehl `haben status` im Image, der Stand aus `betrieb` und für das Firmenportal (#4220) die Anzahl
 * überfälliger Rechnungen und die nächste Frist. Eigenes Modul, weil `betrieb` Rechnungen und Fristen nicht kennen darf.
 *
 * Öffentliche Schnittstelle des Moduls: Andere Module, Server Functions und Routen importieren nur von hier
 * (Modulgrenzen, scripts/modulgrenzen/regel.ts).
 */
export { anstehend, type Anstehend, type InstanzStatus } from "./anstehend.ts";
