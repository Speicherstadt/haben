/*
 * Minimales gültiges PDF/A-3b-Gerüst (1 leere A4-Seite mit XMP-Metadaten-Block) für Vitest-Integrationstests, die
 * Geschäftslogik statt PDF-Satz prüfen: `embedFacturX` bettet darin das echte factur-x.xml ein, ohne 55 Schriften und
 * den Typst-Compiler zu laden. Aktiv nur unter Vitest mit HABEN_TEST_STUB_PDF=1 (setupTestDb in server/test-db.ts);
 * Tests, die das gesetzte PDF prüfen, wählen setupTestDb({ echtePdf: true }).
 */
const MINIMAL_PDF_BASE64 =
  "JVBERi0xLjcKJYGBgYEKCjUgMCBvYmoKPDwKL1R5cGUgL01ldGFkYXRhCi9TdWJ0eXBlIC9YTUwKL0xlbmd0aCAzNzAKPj4Kc3RyZWFtCjw/eHBhY2tldCBiZWdpbj0i77u/IiBpZD0iVzVNME1wQ2VoaUh6cmVTek5UY3prYzlkIj8+PHg6eG1wbWV0YSB4bWxuczp4PSJhZG9iZTpuczptZXRhLyI+PHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj48cmRmOkRlc2NyaXB0aW9uIHJkZjphYm91dD0iIiB4bWxuczpwZGZhRXh0ZW5zaW9uPSJodHRwOi8vd3d3LmFpaW0ub3JnL3BkZmEvbnMvZXh0ZW5zaW9uLyI+PHBkZmFFeHRlbnNpb246c2NoZW1hcz48cmRmOkJhZz48L3JkZjpCYWc+PC9wZGZhRXh0ZW5zaW9uOnNjaGVtYXM+PC9yZGY6RGVzY3JpcHRpb24+PC9yZGY6UkRGPjwveDp4bXBtZXRhPjw/eHBhY2tldCBlbmQ9InciPz4KZW5kc3RyZWFtCmVuZG9iagoKNiAwIG9iago8PAovRmlsdGVyIC9GbGF0ZURlY29kZQovVHlwZSAvT2JqU3RtCi9OIDQKL0ZpcnN0IDIwCi9MZW5ndGggMjY4Cj4+CnN0cmVhbQp4nNVSy0rFMBDd5ytmqatO0zRtpRS0j40Il4srxUW4CZeC3EgfoH/vSVMUF+JawmEyOWeSzCMlJklKUUaVIkW5KqmuRfL48eYoOZizm0VyP9qZnsEyHelFJK1fLwulomnEt7Y1i3n1ZxGDKA1ikTy4xVgwlG/+HnGYvF1PbqJ66IeBuWBmrQDNLDvYFqgACR+cLLEHCrUDZ0XGnN2CGyJ0EWMCv2nzPb6HhVYHTRe1qoz+17vhrT7eIf/6T9UgLW87szi66m4kS51KBlItq6drlGdyZvH/N7nt/6O//Jrhj76HdoemTy7MROz60c1+nU4YA+iaUC9nR3Pn3zFFjJVXOZVKYpZAfgIrKpJjCmVuZHN0cmVhbQplbmRvYmoKCjcgMCBvYmoKPDwKL1NpemUgOAovUm9vdCAyIDAgUgovSW5mbyAzIDAgUgovRmlsdGVyIC9GbGF0ZURlY29kZQovVHlwZSAvWFJlZgovTGVuZ3RoIDQwCi9XIFsgMSAyIDIgXQovSW5kZXggWyAwIDggXQo+PgpzdHJlYW0KeJxjYGD4/5+JgY2BAUQwgggmEMHMyCDAwMDIeAVIMLsxMAAAVQgDVgplbmRzdHJlYW0KZW5kb2JqCgpzdGFydHhyZWYKODM4CiUlRU9G";

let cachedStub: Uint8Array | undefined;

/** Liefert das Platzhalter-PDF, wenn Vitest mit HABEN_TEST_STUB_PDF=1 läuft, sonst undefined */
export function testStubPdf(): Uint8Array | undefined {
  if (process.env.VITEST !== "true" || process.env.HABEN_TEST_STUB_PDF !== "1") return undefined;
  cachedStub ??= new Uint8Array(Buffer.from(MINIMAL_PDF_BASE64, "base64"));
  return cachedStub;
}
