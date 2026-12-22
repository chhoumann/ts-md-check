// The built mapper process on its own, without TypeScript.
import { spawn } from "node:child_process";
import { expect, onTestFinished, test } from "vitest";
import { decoder, encode } from "../src/framing.ts";
import { ROOT } from "./project.ts";

function start() {
  const child = spawn("node", ["./dist/mapper.mjs"], { cwd: ROOT });
  onTestFinished(() => void child.kill());
  const waiting: ((result: any) => void)[] = [];
  const decode = decoder<{ result: unknown }>();
  child.stdout.on("data", (chunk: Buffer) => {
    for (const { result } of decode(chunk)) waiting.shift()!(result);
  });
  const request = (method: string, params: object) =>
    new Promise<any>((resolve) => {
      waiting.push(resolve);
      child.stdin.write(encode({ jsonrpc: "2.0", id: "1", method, params }));
    });
  return { child, request };
}

test("configIdentity is stable and depends on the options", async () => {
  const identity = async (options?: object) => (await start().request("openProject", { projectHandle: "p", options })).configIdentity;
  const [none, again, reveal] = await Promise.all([identity(), identity({}), identity({ reveal: true })]);
  expect(none).toMatch(/^[0-9a-f]{64}$/);
  expect(again).toBe(none);
  expect(reveal).not.toBe(none);
});

test("a failed transform reports an error and leaves the process usable", async () => {
  const { request } = start();
  await request("openProject", { projectHandle: "p" });
  const failed = await request("transform", { projectHandle: "p", fileName: "/a.md", content: null });
  expect(failed.diagnostics).toMatchObject([{ code: 1000, start: 0, length: 0 }]);
  const next = await request("transform", { projectHandle: "p", fileName: "/b.md", content: "```ts\nlet a;\n```" });
  expect(next.supplemental).toHaveLength(1);
});

test("exits when TypeScript closes stdin", async () => {
  const { child, request } = start();
  await request("initialize", {});
  child.stdin.end();
  expect(await new Promise((resolve) => child.on("exit", resolve))).toBe(0);
});
