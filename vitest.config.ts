import { defineConfig } from "vitest/config";

// A broken mapper can make tsc wait forever, so tests need a timeout. It only has to catch hangs:
// some tests run the compiler ten times, which takes over 5 seconds on a busy machine.
export default defineConfig({ test: { testTimeout: 60_000 } });
