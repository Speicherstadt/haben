// Stub-Worker: legt beim echten Senden die Markierung an wie eric.ts und endet dann, wie Kz 83 es sagt, ohne Antwort.
import { writeFileSync } from "node:fs";

process.once("message", ({ request }) => {
  if (request.echt && !request.xml.includes("VORHER")) writeFileSync(request.echt.markierung, "");
  if (request.xml.includes("HAENGT")) setInterval(() => {}, 1000);
  else if (request.xml.includes("FEHLER")) process.send({ type: "error", message: "kaputt" }, () => process.exit(0));
  else if (request.xml.includes("ENDE")) process.exit(3);
  else process.kill(process.pid, "SIGSEGV");
});
