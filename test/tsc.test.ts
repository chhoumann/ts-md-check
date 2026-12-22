// Real `tsc --noEmit --runExternalCode` on test/fixtures/acme. Expected positions were read off guide.md by hand.
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, test } from "vitest";
import { CLIENT, GUIDE, MAPPER, Project, swap, type Edit } from "./project.ts";

const MUST_FAIL_PASSED = "docs/guide.md(21,7) md1001";
const crlf: Edit = swap("\n", "\r\n");

describe.concurrent("tsc", () => {
  test("accepts a correct guide", async (context) => {
    expect(await new Project(context).tsc()).toEqual({ code: 0, out: "" });
  });

  test.for<[name: string, edits: Record<string, Edit>, expected: string[]]>([
    ["an error in a fence", { [GUIDE]: swap("body: string", "body: number") }, ["docs/guide.md(15,7) TS2322", "docs/guide.md(16,18) TS2339"]],
    ["an error in a fence with CRLF line endings", { [GUIDE]: (t) => crlf(swap("body: string", "body: number")(t)) }, ["docs/guide.md(15,7) TS2322", "docs/guide.md(16,18) TS2339"]],
    ["an error in a blockquote fence", { [GUIDE]: swap("1_000", '"1s"') }, ["docs/guide.md(31,47) TS2322"]],
    ["an error in a fence that opens a list item", { [GUIDE]: swap('ClientOptions = { baseUrl: "/" }', "ClientOptions = {}") }, ["docs/guide.md(61,17) TS2741"]],
    ["a must-fail fence that type-checks", { [CLIENT]: swap("count: number", "count: any") }, [MUST_FAIL_PASSED]],
    ["a broken import in a must-fail fence", { [GUIDE]: swap('must-fail\nimport { createClient } from "acme-client"', 'must-fail\n/* why */\nimport { createClient } from "acme"') }, [MUST_FAIL_PASSED, "docs/guide.md(23,30) TS2307"]],
    ["a syntax error in a must-fail fence", { [GUIDE]: swap('("three")', '("three"') }, ["docs/guide.md(24,72) TS1005"]],
    ["an error code after must-fail", { [GUIDE]: swap("must-fail", "must-fail TS2345") }, ["docs/guide.md(21,17) md1003"]],
    ["a misspelled flag", { [GUIDE]: swap("must-fail", "mustfail") }, ["docs/guide.md(21,7) md1003"]],
    ["a must-fail fence with only an import", { [GUIDE]: swap('createClient({ baseUrl: "https://api.example.com" }).setRetries("three");', "// nothing") }, [MUST_FAIL_PASSED]],
    ["an unclosed import comment", { [GUIDE]: (text) => text.split(" -->")[0] }, ["docs/guide.md(3,1) md1005"]],
    ["a marker that does not touch its code span", { [GUIDE]: swap("`ClientOptions`<", "`ClientOptions` <") }, ["docs/guide.md(57,46) md1005"]],
    ["what must-fail hides, with reveal", { "tsconfig.json": swap('ts-md-check"', 'ts-md-check", "options": { "reveal": true }') }, ["docs/guide.md(24,65) TS2345"]],
    ["a renamed member in prose", { [CLIENT]: swap("createClient.retry", "createClient.retryPolicy") }, ["docs/guide.md(32,34) TS2339", "docs/guide.md(5,32) TS2339"]],
    ["a renamed type in prose", { [GUIDE]: swap("`ClientOptions`", "`ClientOption`") }, ["docs/guide.md(57,31) TS2552"]],
    ["a checked reference that is not a symbol", { [GUIDE]: swap("`npm install`", "`npm install`<!--ts-->") }, ["docs/guide.md(7,37) md1002"]],
    // must-fail accepts any semantic error, so line 24 stays silent although setRetries is gone.
    ["a renamed method everywhere but in must-fail", { [CLIENT]: swap("setRetries", "setAttempts") }, ["docs/guide.md(32,10) TS2339", "docs/guide.md(5,87) TS2339"]],
  ])("reports %s", async ([, edits, expected], context) => {
    expect(await new Project(context, edits).errors()).toEqual(expected);
  });

  test("reports exact positions after bytes that are not UTF-8", async (context) => {
    const project = new Project(context);
    const invalid = Buffer.from("```ts\nconst s = '\xff\xc3'; const n: number = s;\nconst m: number = s;\n```\n", "latin1");
    writeFileSync(project.path(GUIDE), invalid);
    expect(await project.errors()).toEqual(["docs/guide.md(2,23) TS2322", "docs/guide.md(3,7) TS2322"]);
  });

  test("rejects unknown options", async (context) => {
    const project = new Project(context, { "tsconfig.json": swap('ts-md-check"', 'ts-md-check", "options": { "revael": true }') });
    const { code, out } = await project.tsc();
    expect(out).toContain("Unknown option 'revael'.");
    expect(code).not.toBe(0);
  });
});

describe.concurrent("tsc --incremental", () => {
  const incremental = ["--incremental", "--tsBuildInfoFile", ".tsbuildinfo"];

  test("reports the same errors as a clean run after every edit", async (context) => {
    const project = new Project(context);
    const steps: [file: string, edit: Edit, errorCount: number][] = [
      [CLIENT, swap("createClient.retry", "createClient.retryPolicy"), 2],
      [GUIDE, swap("createClient.retry", "createClient.retryPolicy"), 0],
      [GUIDE, swap("ts must-fail", "ts"), 1],
      [CLIENT, swap("count: number", "count: any"), 0],
      [GUIDE, (text) => `${text}\n\`createClient.nope\`<!--ts-->\n`, 1],
    ];
    expect(await project.errors(...incremental)).toEqual([]);
    for (const [file, edit, errorCount] of steps) {
      project.edit(file, edit);
      const [warm, clean] = await Promise.all([project.errors(...incremental), project.errors()]);
      expect(warm).toHaveLength(errorCount);
      expect(warm).toEqual(clean);
    }
  });

  test("rechecks when the mapper changes but its package version does not", async (context) => {
    const project = new Project(context);
    expect(await project.tsc(...incremental)).toEqual({ code: 0, out: "" });
    project.edit(MAPPER, swap("\\nexport {};\\n", "\\nexport const wrong: string = 1;\\n"));
    const { code, out } = await project.tsc(...incremental);
    expect(out).toContain("error TS2322");
    expect(code).not.toBe(0);
  });
});

test("the package has no importable files, because importing the mapper would start it", (context) => {
  const { resolve } = createRequire(new Project(context).path("index.js"));
  expect(() => resolve("@chhoumann/ts-md-check/dist/mapper.mjs")).toThrow(expect.objectContaining({ code: "ERR_PACKAGE_PATH_NOT_EXPORTED" }));
});
