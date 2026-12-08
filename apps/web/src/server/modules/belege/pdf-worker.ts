/*
 * Einstieg des Prozesses, der PDFs für die Belegvorschau liest (#2155), für den gebauten Server: PDF_WORKER_PATH zeigt
 * darauf. Für das Laufzeit-Image bündelt ihn scripts/container/laufzeit.ts; die Ende-zu-Ende-Tests nehmen diese Datei,
 * wie sie ist (e2e/server-env.ts). Im Entwicklungsserver startet der Baustein seinen eigenen.
 */
import "@speicherstadt/pdf/worker";
