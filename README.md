# ts-md-check

Type-check the TypeScript in your Markdown docs with `tsc`.

When an API changes, the examples and symbol names in your docs that no longer match become compile errors at the right line of the `.md` file:

```text
docs/guide.md(15,7): error TS2322: Type 'string' is not assignable to type 'number'.
docs/guide.md(21,7): error md1001: This example is marked must-fail, but it type-checks.
```

It is a content mapper for TypeScript 7.1. It never runs your examples, writes no files and has no runtime dependencies.

## Setup

You need TypeScript 7.1 and Node 22 or later. The package is not on npm yet, so build it from this repo with `pnpm install && pnpm build` and add it to your project by path:

```sh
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
    "paths": { "acme-client": ["./src/index.ts"] }
  },
  "include": ["src", "docs"],
  "contentMappers": [{ "package": "@chhoumann/ts-md-check" }]
}
```

The `paths` entry lets examples import your package by its public name. Then run:

```sh
tsc --noEmit --runExternalCode
```

TypeScript refuses to start any content mapper without `--runExternalCode`.

## Code fences

| Fence | Meaning |
| --- | --- |
| ` ```ts ` or ` ```typescript ` | Must type-check |
| ` ```ts must-fail ` | Must have a type error |
| ` ```ts no-check ` | Ignored |

` ```tsx ` works too, if your config sets `jsx`. The case of the language does not matter. Other languages are ignored.

Other words after the language, such as `title="client.ts"`, are left to your renderer. Spellings that can only mean one of these flags, such as `mustfail`, `nocheck` or `expect-error`, are errors.

Each fence is its own module. It needs its own imports, can use top-level `await`, and can reuse names from other fences.

Use `must-fail` to show code that your types reject:

````md
```ts must-fail
import { createClient } from "acme-client";

createClient({ baseUrl: "/" }).setRetries("three");
```
````

If the types later accept this code, the docs fail to compile. Imports at the top of the fence are still checked normally, so a broken import cannot satisfy `must-fail`.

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
| `` `name()` `` | A value |
| `` `name.member` `` | A property of a value |
| `` `Type#member` `` | A member of an instance of the type |

A `<!--ts-->` that does not touch a code span is an error, and so is a `<!--ts` comment that is never closed or is not an import. A note that starts with a space, such as `<!-- ts examples need work -->`, is ignored.

The comments are invisible in rendered Markdown, unless the renderer has HTML turned off.

## Auditing must-fail

`must-fail` hides the errors it expects. Set `reveal` to print them and check that each example fails for the reason you meant:

```json
"contentMappers": [{ "package": "@chhoumann/ts-md-check", "options": { "reveal": true } }]
```

## Errors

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

## Known limits

- **`must-fail` accepts any type error, even the wrong one.** You cannot write `must-fail TS2345`. TypeScript 7.1 never tells a content mapper which errors it found, so the code could not be verified, and the mapper rejects it. Use `reveal` to audit.
- Syntax errors are always reported, including in `must-fail` fences. An unclosed comment is reported at the wrong line.
- `Type#member` does not work for generic types such as `Map#get`.
- A plain `` `name` `` must be imported in a comment. Globals only work as `` `fetch()` `` or `` `Promise.all` ``.
- Your compiler options apply to fences. `noUnusedLocals` reports unused example variables, and top-level `await` needs a project that compiles to ES modules. A separate `tsconfig.json` for docs avoids both.
- A checked code span must fit on one line.
- MDX is not supported.

## License

MIT
