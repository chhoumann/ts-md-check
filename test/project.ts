import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "vitest";

export const ROOT = join(import.meta.dirname, "..");
const PACKAGE = "node_modules/@chhoumann/ts-md-check";
export const GUIDE = "docs/guide.md";
export const CLIENT = "src/client.ts";
export const MAPPER = `${PACKAGE}/dist/mapper.mjs`;

/** The native compiler. Calling it directly skips the Node launcher and gives the LSP a plain stdio pipe. */
export const TSC = (() => {
  const typescript = createRequire(import.meta.url).resolve("typescript/package.json");
  const platform = `@typescript/typescript-${process.platform}-${process.arch}/package.json`;
  return join(dirname(createRequire(typescript).resolve(platform)), "lib/tsc");
})();

export type Edit = (text: string) => string;
export const swap = (from: string, to: string): Edit => (text) => text.replaceAll(from, to);

/**
 * A temporary copy of the acme fixture with this package installed from its built files.
 * Cleanup uses the hook from the test context, because the global one can attach to the wrong concurrent test.
 */
export class Project {
  readonly dir = mkdtempSync(join(tmpdir(), "ts-md-check-"));

  readonly context: TestContext;

  constructor(context: TestContext, edits: Record<string, Edit> = {}) {
    this.context = context;
    context.onTestFinished(() => rmSync(this.dir, { recursive: true, force: true }));
    cpSync(join(ROOT, "test/fixtures/acme"), this.dir, { recursive: true });
    for (const path of ["package.json", "dist"]) cpSync(join(ROOT, path), this.path(`${PACKAGE}/${path}`), { recursive: true });
    for (const [file, edit] of Object.entries(edits)) this.edit(file, edit);
  }

  path(file: string): string {
    return join(this.dir, file);
  }

  read(file: string): string {
    return readFileSync(this.path(file), "utf8");
  }

  edit(file: string, change: Edit) {
    const before = this.read(file);
    const after = change(before);
    if (after === before) throw new Error(`The edit to ${file} changed nothing`);
    writeFileSync(this.path(file), after);
  }

  tsc(...args: string[]): Promise<{ code: number; out: string }> {
    return new Promise((resolve) => {
      execFile(TSC, ["-p", ".", "--noEmit", "--runExternalCode", ...args], { cwd: this.dir, timeout: 20_000 }, (error, stdout, stderr) =>
        resolve({ code: error ? Number(error.code) : 0, out: stdout + stderr }));
    });
  }

  /** The position and code of each error, sorted. */
  async errors(...args: string[]): Promise<string[]> {
    const { out } = await this.tsc(...args);
    return [...out.matchAll(/^(\S+): error (\w+):/gm)].map(([, at, code]) => `${at} ${code}`).sort();
  }
}
