// The process TypeScript starts: JSON-RPC over stdio. stdout carries protocol messages only.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Code } from "./codes.ts";
import { decoder, encode } from "./framing.ts";
import { transform, type Options } from "./transform.ts";

interface Request {
  id: string;
  method: string;
  params: { projectHandle: string; options?: Options; content: string };
}

/** The running bundle. Its hash is part of configIdentity, because TypeScript otherwise keys incremental state on name@version only. */
const self = readFileSync(import.meta.filename);
const projects = new Map<string, Options>();

const methods: Record<string, (params: Request["params"]) => unknown> = {
  initialize: () => ({ positionEncoding: "utf-16", diagnosticSource: "md" }),
  openProject({ projectHandle, ...params }) {
    const options = params.options ?? {};
    projects.set(projectHandle, options);
    const configIdentity = createHash("sha256").update(self).update(canonical(options)).digest("hex");
    return { configIdentity, optionDiagnostics: optionDiagnostics(options) };
  },
  closeProject({ projectHandle }) {
    projects.delete(projectHandle);
    return null;
  },
  transform({ projectHandle, content }) {
    try {
      return transform(content, projects.get(projectHandle) ?? {});
    } catch (error) {
      // TypeScript stops using a mapper that crashes or returns errors, so a failure must stay inside its own file.
      const diagnostic = { messageText: `Internal error in ts-md-check: ${error}`, start: 0, length: 0, code: Code.Internal };
      return { text: "export {};\n", extension: ".ts", diagnostics: [diagnostic] };
    }
  },
};

function canonical(options: object): string {
  return JSON.stringify(options, Object.keys(options).sort());
}

function optionDiagnostics(options: object) {
  return Object.entries(options).flatMap(([name, value]) => {
    if (name !== "reveal") return [{ path: [name], messageText: `Unknown option '${name}'.`, code: Code.BadOption }];
    if (typeof value !== "boolean") return [{ path: [name], messageText: "Option 'reveal' must be true or false.", code: Code.BadOption }];
    return [];
  });
}

const decode = decoder<Request>();
process.stdin.on("data", (chunk: Buffer) => {
  for (const { id, method, params } of decode(chunk)) {
    const reply = Object.hasOwn(methods, method)
      ? { result: methods[method](params) }
      : { error: { code: -32601, message: `Method not found: ${method}` } };
    process.stdout.write(encode({ jsonrpc: "2.0", id, ...reply }));
  }
});
