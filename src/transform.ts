import { Code } from "./codes.ts";
import type { Diagnostic, Output, TransformResult } from "./protocol.ts";
import { scan, type Item } from "./scan.ts";
import { Virtual } from "./virtual.ts";

export interface Options {
  /** Report the errors that must-fail fences hide. */
  reveal?: boolean;
}

const NAME = "[\\p{ID_Start}_$][\\p{ID_Continue}$]*";
const REF = new RegExp(`^(${NAME}(?:\\.${NAME})*)(?:#(${NAME}))?(\\(\\))?$`, "u");

/** A word in the info string, including a quoted value such as `title="a b"`. */
const FLAG = /(?:=(?:"[^"]*"|'[^']*')|\S)+/g;
const ERROR_CODE = /^(?:ts)?\d{4,5}$/i;
/** Spellings that can only be meant as must-fail (group 1) or no-check. */
const MISSPELLED = /^[{,:]?(?:(must[-_]?fail|expect[-_]?error)|no[-_]?check)(?![\w-])/i;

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
    else if (item.kind === "badComment") {
      const messageText = "This comment checks nothing. Write `<!--ts import ... -->`, or put `<!--ts-->` directly after a code span that fits on one line.";
      diagnostics.push({ messageText, start: item.start, length: item.end - item.start, code: Code.BadComment });
    } else {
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
  const [prefix, name] = /^\s*([^\s{:,]*)/.exec(info)!;
  const language = name.toLowerCase();
  const flags = [...info.slice(prefix.length).matchAll(FLAG)].map((match) => ({ text: match[0], start: infoStart + prefix.length + match.index }));
  if (!["ts", "typescript", "tsx"].includes(language) || flags.some(({ text }) => text === "no-check")) return undefined;

  const mustFail = flags.find(({ text }) => text === "must-fail");
  for (const { text, start } of flags) {
    const misspelled = MISSPELLED.exec(text);
    let messageText;
    if (mustFail && ERROR_CODE.test(text))
      messageText = `must-fail cannot check for ${text}, because TypeScript does not tell content mappers which errors it found. Remove the code.`;
    else if (misspelled && text !== "must-fail")
      messageText = `Unknown flag '${text}'. Write '${misspelled[1] ? "must-fail" : "no-check"}' as a separate word.`;
    if (messageText) diagnostics.push({ messageText, start, length: text.length, code: Code.BadFlag });
  }

  const out = new Virtual(md);
  for (const [start, end] of joinLines(lines)) out.verbatim(start, end);
  const codeEnd = out.text.length;
  const bodyStart = IMPORTS.exec(out.text)![0].length;
  out.synth("\nexport {};\n");
  const output: Output = { text: out.text, extension: language === "tsx" ? ".tsx" : ".ts", mappings: out.mappings };

  if (mustFail && !options.reveal)
    output.diagnosticDirectives = {
      unusedExpectDirectiveDiagnostics: [{ code: Code.MustFailPassed, messageText: "This example is marked must-fail, but it type-checks." }],
      directives: [[mustFail.start, mustFail.text.length, bodyStart, codeEnd, 1]],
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
