import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { decoder, encode } from "../src/framing.ts";
import { TSC, type Project } from "./project.ts";

interface Message { id?: number; method?: string; params?: any; result?: any; error?: { message: string } }
export interface Position { line: number; character: number }

/** Starts `tsc --lsp` on a project, with every given file open. */
export async function startLsp(project: Project, files: string[]) {
  const child = spawn(TSC, ["--lsp", "--stdio"], { cwd: project.dir, stdio: ["pipe", "pipe", "ignore"] });
  project.context.onTestFinished(() => void child.kill());
  const pending = new Map<number, (message: Message) => void>();
  const send = (message: object) => child.stdin.write(encode({ jsonrpc: "2.0", ...message }));
  const decode = decoder<Message>();
  child.stdout.on("data", (chunk: Buffer) => {
    for (const message of decode(chunk)) {
      if (!message.method) pending.get(message.id!)?.(message);
      // The server asks for client configuration and waits for the answer.
      else if (message.id !== undefined) send({ id: message.id, result: message.params?.items?.map(() => ({})) ?? null });
    }
  });

  let nextId = 0;
  const request = (method: string, params: object) =>
    new Promise<any>((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, ({ result, error }) => (error ? reject(new Error(`${method}: ${error.message}`)) : resolve(result)));
      send({ id, method, params });
    });
  const uri = (file: string) => pathToFileURL(project.path(file)).href;

  await request("initialize", {
    processId: process.pid,
    rootUri: pathToFileURL(project.dir).href,
    workspaceFolders: [{ uri: pathToFileURL(project.dir).href, name: "root" }],
    initializationOptions: { runExternalCode: true },
    capabilities: { workspace: { configuration: true }, textDocument: { diagnostic: {}, hover: { contentFormat: ["plaintext"] }, rename: {} } },
  });
  send({ method: "initialized", params: {} });
  for (const file of files)
    send({ method: "textDocument/didOpen", params: { textDocument: { uri: uri(file), languageId: file.endsWith(".md") ? "markdown" : "typescript", version: 1, text: project.read(file) } } });

  let version = 1;
  return {
    at: (method: string, file: string, position: Position, extra: object = {}) =>
      request(`textDocument/${method}`, { textDocument: { uri: uri(file) }, position, ...extra }),
    /** Diagnostics as "line:column code", zero-based. */
    async diagnostics(file: string): Promise<string[]> {
      const { items } = await request("textDocument/diagnostic", { textDocument: { uri: uri(file) } });
      return items.map(({ range, code }: any) => `${range.start.line}:${range.start.character} ${code}`);
    },
    /** Changes an open document without saving it. */
    change: (file: string, text: string) =>
      send({ method: "textDocument/didChange", params: { textDocument: { uri: uri(file), version: ++version }, contentChanges: [{ text }] } }),
  };
}

/** Finds the text and returns the position `offset` characters after its start. */
export function find(project: Project, file: string, text: string, offset = 0): Position {
  const before = project.read(file).split(text)[0].split("\n");
  return { line: before.length - 1, character: before.at(-1)!.length + offset };
}

/** Applies the edits of a rename to the files on disk. */
export function applyRename(project: Project, { changes }: { changes: Record<string, { range: { start: Position; end: Position }; newText: string }[]> }) {
  for (const [uri, edits] of Object.entries(changes)) {
    const file = uri.slice(pathToFileURL(project.dir).href.length + 1);
    project.edit(file, (text) => {
      const lines = text.split("\n");
      for (const { range: { start, end }, newText } of edits.toSorted((a, b) => b.range.start.character - a.range.start.character))
        lines[start.line] = lines[start.line].slice(0, start.character) + newText + lines[start.line].slice(end.character);
      return lines.join("\n");
    });
  }
}
