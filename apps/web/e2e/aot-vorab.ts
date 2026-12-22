/**
 * Läuft im vorab übersetzten Server vor der App, wenn ihn `bun scripts/container/aot.ts --vorab apps/web/e2e/aot-vorab.ts`
 * gebaut hat. Nur e2e/start-server.ts schaltet die Dateien ein (e2e/vorab.ts); Server, die ein Test selbst startet
 * (e2e/eigener-server.ts), laufen ohne sie wie im Betrieb.
 */
if (process.env.E2E_AOT_VORAB === "1") {
  await import("./keep-alive-preload.ts");
  if (process.env.E2E_BMF_STUB === "1") await import("./bmf-stub.ts");
}
export {};
