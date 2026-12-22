import { describe, expect, test } from "vitest";
import { transform } from "../src/transform.ts";

/** What the mapper checks in a document: prose references as written, and the code of each fence. */
function checked(md: string) {
  const { mappings, supplemental, diagnostics } = transform(md, {});
  return {
    prose: mappings.map(([, , start, length]) => md.slice(start, start + length)),
    fences: supplemental.map(({ text }) => text.replace("\nexport {};\n", "")),
    diagnostics: diagnostics.map(({ code }) => code),
  };
}

describe("ignores", () => {
  test.for(Object.entries({
    "unmarked inline code": "`npm install` `README.md` `retry` `foo.bar()` `--runExternalCode` `a.b.c` `Client#x` `$HOME`",
    "the syntax shown in a longer code span": "`` `foo.bar`<!--ts--> ``",
    "an escaped backtick": "\\`foo.bar`",
    "other comments": "<!-- typescript import x --> <!--tsx-->`a`<!--todo--> <!-- ts needs a rewrite --> <!--ts: todo--> <!-- open",
    "commented-out references and fences": "<!--\n`foo`<!- -ts- ->\n```ts\nbroken(\n```\n-->",
    "a fence shown in a longer fence": "````md\n```ts\nbroken(\n```\n`x.y`<!--ts-->\n````",
    "a list fence in another language": "- ```bash\n  a\n  ```\n",
    "other languages": "```bash\nts\n```\n```tsv\na\n```\n~~~js\nbroken(\n~~~\n```\nplain\n```",
    "no-check": "```ts no-check\nbroken(\n```",
    "a code span with three backticks": "```ts not a fence``` text",
  }))("%s", ([, md]) => {
    expect(checked(md)).toEqual({ prose: [], fences: [], diagnostics: [] });
  });
});

describe("finds", () => {
  test("references after an unpaired backtick, an emoji and CRLF", () => {
    expect(checked("a ` tick\r\n\u{1F600} `x.y()`<!-- ts -->\r\n").prose).toEqual(["x.y"]);
  });

  test("both parts of an instance member", () => {
    expect(checked("> `Client#retry()`<!--ts-->").prose).toEqual(["Client", "retry"]);
  });

  test("fences with tildes, long markers, list markers and renderer syntax", () => {
    const md = "~~~ts\na\n~~~\n````typescript\n```\n````\n- ```ts{1,3}\n  b\n  ```\n1. > ```ts:line-numbers\n   > c\n   > ```\n";
    expect(checked(md).fences).toEqual(["a\n", "```\n", "  b\n", "c\n"]);
  });

  test("fences that end with their blockquote or with the file", () => {
    expect(checked("> > ```tsx\n> > a\n> outside\n```ts\nb").fences).toEqual(["a\n", "b"]);
  });
});

describe("fence info", () => {
  /** The code and source text of each error, and whether the fence is checked and must fail. */
  const read = (info: string) => {
    const md = `\`\`\`${info}\na;\n\`\`\``;
    const { diagnostics, supplemental } = transform(md, {});
    const [directive] = supplemental[0]?.diagnosticDirectives?.directives ?? [];
    return {
      errors: diagnostics.map(({ code, start, length }) => `${code} ${md.slice(start, start + length)}`),
      checked: supplemental.length === 1,
      mustFailAt: directive?.[0],
    };
  };

  test.for([
    ["ts must-fail TS2345", "TS2345"],
    ["ts must-fail ts2345", "ts2345"],
    ["ts must-fail 2345", "2345"],
    ["ts TS2345 must-fail", "TS2345"],
    ['ts must-fail title="a b" TS2345', "TS2345"],
    ["ts mustfail", "mustfail"],
    ["ts must_fail", "must_fail"],
    ["ts Must-Fail", "Must-Fail"],
    ["ts {must-fail}", "{must-fail}"],
    ["ts must-fail=TS2345", "must-fail=TS2345"],
    ["ts,must-fail", ",must-fail"],
    ["ts expect-error", "expect-error"],
    ["ts nocheck", "nocheck"],
    ["ts noCheck", "noCheck"],
  ])("rejects %s", ([info, flag]) => {
    expect(read(info).errors).toEqual([`1003 ${flag}`]);
  });

  test.for([
    'ts title="foo.ts"', "ts {1,3} showLineNumbers", "ts:line-numbers {2}", "ts{1,3}", "ts twoslash", "ts [must-fail demo]",
    "ts showLineNumbers=2024", "ts must-failure", 'ts title="the no-check flag"', "ts title='a must-fail b'", 'ts title="nocheck"',
  ])("checks %s normally", (info) => {
    expect(read(info)).toEqual({ errors: [], checked: true, mustFailAt: undefined });
  });

  test("finds the flag after a title that mentions it", () => {
    expect(read('ts title="a must-fail b" must-fail').mustFailAt).toBe(28);
  });

  test("ignores the case of the language, like GitHub", () => {
    expect(["TS", "TypeScript", "TSX"].map((info) => read(info).checked)).toEqual([true, true, true]);
  });
});

test.for([
  ["a marker after plain text", "retry<!--ts-->", "<!--ts-->"],
  ["a marker after a space", "`retry` <!-- ts -->", "<!-- ts -->"],
  ["a marker after a code span on two lines", "`a.\nb`<!--ts-->", "<!--ts-->"],
  ["a misspelled import", '<!--ts improt { a } from "a" -->', '<!--ts improt { a } from "a" -->'],
  ["an unclosed import", '<!-- ts import { a } from "a"\n\n```ts\na;\n```', '<!-- ts import { a } from "a"'],
  ["an unclosed marker", "`a`<!--ts->\ntext", "<!--ts->"],
])("reports %s", ([, md, comment]) => {
  const { diagnostics } = transform(md, {});
  expect(diagnostics.map(({ code, start, length }) => [code, md.slice(start, start + length)])).toEqual([[1005, comment]]);
});

describe("must-fail", () => {
  const body = (code: string) => {
    const { text, diagnosticDirectives } = transform(`\`\`\`ts must-fail\n${code}\n\`\`\``, {}).supplemental[0];
    const [, , start, end] = diagnosticDirectives!.directives[0];
    return text.slice(start, end);
  };

  test.for([
    ["one-line imports", 'import a from "a"; // it\'s\nimport "b"\nuse(a);\n'],
    ["multi-line imports", 'import {\n  a, // first\n  type B,\n} from "a";\nuse(a);\n'],
    ["comments before imports", '/**\n * Docs.\n */\n// Note\nimport a from "a" with { type: "json" };\nuse(a);\n'],
    ["import assignments", 'import a = require("a");\nuse(a);\n'],
  ])("leaves %s outside the contract", ([, code]) => {
    expect(body(code)).toBe("use(a);\n\n");
  });

  test("covers dynamic imports", () => {
    expect(body('import("a").then(use);')).toBe('import("a").then(use);\n');
  });
});
