import type { Diagnostic, Output, TransformResult } from "./protocol.ts";
import { scan, type Item } from "./scan.ts";
import { Virtual } from "./virtual.ts";

export interface Options {
  /** Report the errors that must-fail fences hide. */
  reveal?: boolean;
}

/** Codes of the errors this mapper reports. TypeScript prints them as md1001 and so on. */
const Code = { MustFailPassed: 1001, BadRef: 1002, BadFlag: 1003 } as const;

const NAME = "[\\p{ID_Start}_$][\\p{ID_Continue}$]*";
const REF = new RegExp(`^(${NAME}(?:\\.${NAME})*)(?:#(${NAME}))?(\\(\\))?$`, "u");

/** Whitespace, comments and import statements at the top of a fence. */
const IMPORTS = /^(?:\s+|\/\/.*|\/\*[^]*?\*\/|import\b(?!\s*[.(])[^;"'`]*(["']).*?\1(?:\s*with\s*\{[^}]*\})?\)?;?)*/;

/**
 * Turns a Markdown file into virtual TypeScript. Prose references share one module, and each fence is its own module.
 * All offsets are UTF-16.
 */
export function transform(md: string, options: Options): TransformResult {
  const prose = new Virtual(md);
  const diagnostics: Diagnostic[] = [];
  const supplemental: Output[] = [];
  for (const [index, item] of scan(md).entries()) {
    if (item.kind === "import") prose.verbatim(item.start, item.end).synth("\n;\n");
    else if (item.kind === "ref") reference(prose, item, index, diagnostics);
    else {
      const output = fence(md, item, diagnostics, options);
      if (output) supplemental.push(output);
    }
  }
  prose.synth("export {};\n");
  return { text: prose.text, extension: ".ts", mappings: prose.mappings, diagnostics, supplemental };
}

function reference(out: Virtual, { start, end }: Item & { kind: "ref" }, index: number, diagnostics: Diagnostic[]) {
  const match = REF.exec(out.source.slice(start, end));
  if (!match) {
    const messageText = "A checked reference must be a symbol path such as `client.retry` or `Client#retry`.";
    diagnostics.push({ messageText, start, length: end - start, code: Code.BadRef });
    return;
  }
  const [, path, member, call] = match;
  const pathEnd = start + path.length;
  if (member) out.synth("void (undefined! as ").verbatim(start, pathEnd).synth(").").verbatim(pathEnd + 1, pathEnd + 1 + member.length).synth(";\n");
  else if (call || path.includes(".")) out.synth("void (").verbatim(start, pathEnd).synth(");\n");
  // A bare name can be a type or a value. An export specifier accepts both.
  else out.synth("export type { ").verbatim(start, pathEnd).synth(` as ref${index} };\n`);
}

function fence(md: string, { info, infoStart, lines }: Item & { kind: "fence" }, diagnostics: Diagnostic[], options: Options): Output | undefined {
  // The language ends at a space or at renderer syntax such as `ts{1,3}` or `ts:line-numbers`.
  const language = /^\s*([^\s{:,]*)/.exec(info)![1];
  const flags = info.trim().split(/\s+/).slice(1);
  if (!["ts", "typescript", "tsx"].includes(language) || flags.includes("no-check")) return undefined;

  const out = new Virtual(md);
  for (const [start, end] of joinLines(lines)) out.verbatim(start, end);
  const codeEnd = out.text.length;
  const bodyStart = IMPORTS.exec(out.text)![0].length;
  out.synth("\nexport {};\n");
  const output: Output = { text: out.text, extension: language === "tsx" ? ".tsx" : ".ts", mappings: out.mappings };

  const mustFail = flags.indexOf("must-fail");
  if (mustFail < 0) return output;
  const flagStart = infoStart + info.indexOf("must-fail");
  const code = flags[mustFail + 1] ?? "";
  if (/^TS\d+$/.test(code)) {
    const messageText = `must-fail cannot check for ${code}, because TypeScript does not tell content mappers which errors it found. Remove the code.`;
    diagnostics.push({ messageText, start: md.indexOf(code, flagStart), length: code.length, code: Code.BadFlag });
  }
  if (!options.reveal)
    output.diagnosticDirectives = {
      unusedExpectDirectiveDiagnostics: [{ code: Code.MustFailPassed, messageText: "This example is marked must-fail, but it type-checks." }],
      directives: [[flagStart, "must-fail".length, bodyStart, codeEnd, 1]],
    };
  return output;
}

/** Merges adjacent lines. A fence outside a blockquote becomes one segment, so errors that span lines keep their exact range. */
function joinLines(lines: [number, number][]): [number, number][] {
  const merged: [number, number][] = [];
  for (const [start, end] of lines) {
    const last = merged.at(-1);
    if (last?.[1] === start) last[1] = end;
    else merged.push([start, end]);
  }
  return merged;
}
