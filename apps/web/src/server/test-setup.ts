import { setTestEnv } from "./test-umgebung.ts";

// setupFiles von Vitest: läuft in jedem Worker vor den Imports jeder Testdatei, auch mit --no-isolate
setTestEnv();
