# ts-md-check

When you run `tsc`, ts-md-check type-checks the TypeScript examples in your Markdown docs, and any symbol names you mark in the prose. It is a [content mapper](https://www.typescriptlang.org/docs/handbook/content-mappers/introduction.html), the TypeScript 7.1 feature that lets `tsc` check files that are not TypeScript.

Say your guide has this example, and `client.get` returns a `Promise<string>`:

````md
# Client guide

```ts
import { createClient } from "acme-client";

const client = createClient({ baseUrl: "/" });
const users: number = await client.get("/users");
```
````

`tsc` reports the error at its position in the Markdown file:

```text
docs/guide.md(7,7): error TS2322: Type 'string' is not assignable to type 'number'.
```

## Setup

You need TypeScript 7.1 and Node 22 or later. The package is not on npm yet, so build it from source. Run this in your project:

```sh
git clone https://github.com/chhoumann/ts-md-check.git ../ts-md-check
(cd ../ts-md-check && pnpm install && pnpm build)
pnpm add -D typescript@7.1 ../ts-md-check
```

Include your docs in `tsconfig.json` and name the mapper:

```json
{
  "compilerOptions": {
    "strict": true,
    "noEmit": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "paths": {
      "acme-client": ["./src/index.ts"]
    }
  },
  "include": ["src", "docs", "README.md"],
  "contentMappers": [
    {
      "package": "@chhoumann/ts-md-check"
    }
  ]
}
```

The `paths` entry lets examples import your package by its public name. Then run:

```sh
pnpm exec tsc --runExternalCode
```

A content mapper is a program that `tsc` starts. Without `--runExternalCode`, TypeScript refuses to start it and reports `TS18068`.

### Incremental builds

`tsc --incremental` works. Your docs are checked again when the mapper's code or options change, even if its version stays the same.

## Code fences

| Fence | Meaning |
| --- | --- |
| ` ```ts ` or ` ```typescript ` | Must type-check |
| ` ```tsx ` | Must type-check |
| ` ```ts must-fail ` | Must have a type error |
| ` ```ts no-check ` | Ignored |

The case of the language does not matter. Fences in other languages are ignored, including `mts` and `cts`.

JSX needs the `jsx` option and JSX types. For React, set `"jsx": "react-jsx"` and install `@types/react`.

Each fence is its own module. It needs its own imports, can use top-level `await`, and can reuse names from other fences.

### Examples that must fail

Use `must-fail` to show code that your types reject:

````md
```ts must-fail
import { createClient } from "acme-client";

createClient({ baseUrl: "/" }).setRetries("three");
```
````

If your types later accept this code, `tsc` fails with `md1001`. Imports at the top of the fence are still checked normally, so a broken import there cannot satisfy `must-fail`.

Any other type error does satisfy it, including one caused by your compiler options. With `noUnusedLocals`, an unused variable is enough. In a project that compiles to CommonJS, so is a top-level `await`. If your project has either setting, check your docs with a separate `tsconfig.json` that does not.

### Auditing `must-fail`

Set `reveal` to print the errors that `must-fail` hides:

```json
"contentMappers": [
  {
    "package": "@chhoumann/ts-md-check",
    "options": { "reveal": true }
  }
]
```

Use it for a one-off review, then remove it. While it is on, `tsc` fails on every correct `must-fail` example, and `md1001` is off, so an example that wrongly type-checks reports nothing.

### Flag mistakes

Common misspellings such as `mustfail`, `nocheck` and `expect-error` are errors:

```text
docs/guide.md(3,7): error md1003: Unknown flag 'mustfail'. Write 'must-fail' as a separate word.
```

An error code, as in `must-fail TS2345`, is also an error. TypeScript 7.1 does not tell a content mapper which errors it found, so the mapper could not verify the code.

Any other word, such as `title="client.ts"`, is left to your Markdown renderer. That includes typos the mapper does not recognize. A `must-fial` fence is checked as plain `ts`: you see its type error if it has one, and nothing if it type-checks.

## Symbols in prose

Inline code is not checked unless you mark it. Import the names once in a comment, then put `<!--ts-->` directly after a code span:

```md
<!--ts import { createClient, type Client, type ClientOptions } from "acme-client" -->

Tune `createClient.retry`<!--ts--> or call `Client#setRetries()`<!--ts--> later.
See `ClientOptions`<!--ts--> for the rest.
```

| Reference | Meaning |
| --- | --- |
| `` `name` `` | An imported value or type |
| `` `name()` `` | A value. It does not have to be callable |
| `` `name.member` `` | A property of a value |
| `` `Type#member` `` | A member of an instance of the type |

The comments are invisible in rendered Markdown, unless the renderer has HTML turned off.

A `ts` comment that checks nothing is an error. That covers a `<!--ts-->` that does not touch a code span, a `<!--ts` comment that is not an import, and one that is never closed. An ordinary note such as `<!-- ts examples need work -->` is ignored.

## Error codes

Errors with a `TS` code come from TypeScript. The mapper adds its own:

| Code | Meaning |
| --- | --- |
| `md1000` | Internal error in ts-md-check |
| `md1001` | A `must-fail` example type-checks |
| `md1002` | A marked code span is not a symbol path |
| `md1003` | A fence flag is misspelled, or `must-fail` has an error code |
| `md1004` | An option in `tsconfig.json` is unknown or has the wrong type |
| `md1005` | A `ts` comment checks nothing |

## Editors

Hover, Go to Definition, Find References and Rename work in fences and on marked symbols. Find References also covers docs that are not open, and renaming a symbol in your source updates the docs.

This is tested with raw requests to `tsc --lsp --stdio`, with `initializationOptions: { "runExternalCode": true }`. The VS Code extension has not been tested yet.

## Scope and limits

ts-md-check only checks. It never runs your examples and does not compile them to JavaScript. Keep `noEmit` on, because with `declaration` enabled TypeScript writes `.d.ts` files for your docs.

- Your compiler options apply to every fence. `noUnusedLocals` also reports unused variables in normal examples.
- Only `.md` files are checked. MDX is not supported.
- A broken import after the first statement satisfies `must-fail`. Keep imports at the top.
- Syntax errors are always reported, including in `must-fail` fences. An unclosed `/*` comment can be reported at the wrong line.
- A plain `` `name` `` must be imported in a comment, even if it is a global. The other forms work with globals, as in `` `fetch()` ``, `` `Promise.all` `` and `` `Response#json()` ``.
- `Type#member` does not work for generic types such as `Map#get`.
- `acme.Client` fails with `TS2339` if `acme` is a namespace import and `Client` is a type. Import the type by name.
- A checked code span must fit on one line.
- Stray bytes that are not UTF-8 are fine, with one exception. A surrogate encoded as UTF-8 (such as `ED A0 80`), in or before checked code, fails the whole file with `TS18073`.

## Development

`pnpm check` runs the type checker, the linters, a fresh build and all tests.

The build is one file of about 11 kB with no runtime dependencies. There is no JavaScript API. Only `package.json` is exported, because importing `dist/mapper.mjs` would start the mapper.

## License

MIT
