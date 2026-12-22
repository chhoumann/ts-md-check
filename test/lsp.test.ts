// Raw requests to `tsc --lsp --stdio` on test/fixtures/acme.
import { describe, expect, test } from "vitest";
import { applyRename, find, startLsp } from "./lsp.ts";
import { CLIENT, GUIDE, Project, swap } from "./project.ts";

/** "file:line" for each location, one-based. */
const places = (locations: { uri: string; range: { start: { line: number } } }[]) =>
  locations.map(({ uri, range }) => `${uri.split("/").slice(-2).join("/")}:${range.start.line + 1}`).sort();

describe.concurrent("tsc --lsp", () => {
  test("finds references in docs that are not open", async (context) => {
    const project = new Project(context);
    const lsp = await startLsp(project, [CLIENT]);
    const at = find(project, CLIENT, "createClient.retry = ", 13);
    expect(places(await lsp.at("references", CLIENT, at, { context: { includeDeclaration: true } }))).toEqual([
      "docs/guide.md:32", "docs/guide.md:5", "src/client.ts:14", "src/client.ts:22",
    ]);
  });

  test("hovers and goes to the definition from prose, and ignores unmarked code", async (context) => {
    const project = new Project(context);
    const lsp = await startLsp(project, [CLIENT, GUIDE]);
    const member = find(project, GUIDE, "Client#setRetries", 8);
    expect(JSON.stringify(await lsp.at("hover", GUIDE, member))).toContain("setRetries(count: number): void");
    expect(places(await lsp.at("definition", GUIDE, member))).toEqual(["src/client.ts:10"]);
    const type = find(project, GUIDE, "`ClientOptions`", 1);
    expect(places(await lsp.at("definition", GUIDE, type))).toEqual(["src/client.ts:1"]);
    expect(await lsp.at("hover", GUIDE, find(project, GUIDE, "`retry`", 1))).toBeNull();
  });

  test.for([
    ["a member, from its declaration", CLIENT, "createClient.retry = ", 13, "`createClient.renamed`<!--ts-->"],
    ["a method, from its declaration", CLIENT, "setRetries(count: number)", 0, "`Client#renamed()`<!--ts-->"],
    ["a type, from its declaration", CLIENT, "interface ClientOptions", 10, "`renamed`<!--ts-->"],
    ["a member, from prose", GUIDE, "createClient.retry`", 13, "`createClient.renamed`<!--ts-->"],
  ] as const)("renames %s", async ([, file, text, offset, expected], context) => {
    const project = new Project(context);
    const lsp = await startLsp(project, [CLIENT, GUIDE]);
    applyRename(project, await lsp.at("rename", file, find(project, file, text, offset), { newName: "renamed" }));
    expect(project.read(GUIDE)).toContain(expected);
    expect(await project.tsc()).toEqual({ code: 0, out: "" });
  });

  test("follows unsaved edits and recovers from malformed Markdown", async (context) => {
    const project = new Project(context);
    const lsp = await startLsp(project, [CLIENT, GUIDE]);
    expect(await lsp.diagnostics(GUIDE)).toEqual([]);
    lsp.change(CLIENT, swap("count: number", "count: any")(project.read(CLIENT)));
    expect(await lsp.diagnostics(GUIDE)).toEqual(["20:6 1001"]);
    lsp.change(GUIDE, "<!--ts import { ```ts must-fail\n> ~~~ts\n`");
    expect(await lsp.diagnostics(GUIDE)).toEqual(["0:0 1005"]);
    lsp.change(CLIENT, project.read(CLIENT));
    lsp.change(GUIDE, project.read(GUIDE));
    expect(await lsp.diagnostics(GUIDE)).toEqual([]);
  });
});
