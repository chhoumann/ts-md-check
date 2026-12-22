# Agent instructions

A TypeScript 7.1 content mapper that type-checks Markdown. TypeScript starts `dist/mapper.mjs` and talks to it over stdio.

| File | Job |
| --- | --- |
| `src/scan.ts` | Finds fences, import comments and marked code spans |
| `src/transform.ts` | Turns them into virtual TypeScript with a span map |
| `src/virtual.ts` | Builds text and span map together |
| `src/codes.ts` | The `md` error codes, listed in the README |
| `src/mapper.ts` | JSON-RPC methods, options and `configIdentity` |
| `src/framing.ts` | Message framing, shared with the LSP tests |
| `test/fixtures/acme` | The project that the `tsc` and LSP tests copy and edit |

## Commands

- `pnpm build` bundles the mapper.
- `pnpm check` runs `tsc`, `oxlint`, `knip`, a fresh build and all tests. It must pass before every commit.

## Rules

- No runtime dependencies. The bundle stays one file, because startup time is paid on every `tsc` run.
- Never write to stdout from the mapper except protocol messages. One stray line fails the file.
- Never let `transform` crash the process. TypeScript stops using a mapper after repeated failures.
- `configIdentity` must cover everything that affects output. Otherwise `tsc --incremental` can pass on stale results.
- Unmarked prose must never be checked. Add a case to the "ignores" tests when you change the scanner.
- Expected positions in tests are read off the fixture by hand, not copied from output.
- Use plain hyphens in prose.
