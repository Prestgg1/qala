---
title: Writing code for scriptc
---

# Writing code for scriptc

Qala apps are compiled by [scriptc](https://scriptc.dev), which turns a statically analysable subset of TypeScript into machine code. `qala build` uses `--node-islands=off`, so code outside the subset fails the build instead of silently pulling in Node.js.

The framework was first built against scriptc 0.4.13. Every rule below was **re-verified on scriptc 0.4.16 and 0.4.17** with a probe program per rule (`bun scripts/native-probes.ts` in the Qala repository builds each one with `scriptc build --node-islands=off` and compares the binary's output with Bun's; CI runs it on every scriptc bump).

## Rules that still apply

**Import packages by name.** `import path from "node:path"` fails (scriptc SC1012); write `import { join } from "node:path"` (or `import * as path from "node:path"`). `qala check` warns (QALA206) and `--fix` rewrites it.

**No `export * from "a-package"`.** Re-exporting a package or builtin module fails (SC1014); list the names. `qala check` warns (QALA207) and `--fix` lists them for you. `export * from "./file"` is fine.

**Packages need declarations, so the framework ships as source.** scriptc compiles an npm package only if it ships its own `.d.ts`; Qala packages are TypeScript source, mapped with `tsconfig` `paths`, and compiled together with your code.

**Override abstract methods without `async`.** An `async` method cannot override an abstract method (SC1090: async methods dispatch statically); return the promise instead (`find(id: string): Promise<Task | null> { return this.db.table(Task).find(id); }`). `qala check` warns (QALA201) and `--fix` rewrites it.

**Give abstract DI tokens a type argument, and type union factories.** `singleton(Repo, () => new PgRepo())` fails to build (a `typeof Repo` flowing into a `typeof PgRepo` slot); `singleton<Repo>(Repo, ...)` works. A factory returning `PgRepo | MemRepo` where `Repo` is expected builds but throws a `TypeError` at run time; annotate it `(): Repo => ...`. `qala check` warns (QALA202, QALA203) and `--fix` rewrites both.

**Narrow before casting into a union.** `const row: Row | null = raw as Row` while `raw` still holds `null` throws at run time (`null is not representable in the target union`); check for `null` first, then cast.

**Types are checked at run time at typed boundaries.** If a value claims a type it does not have, the native binary throws a `TypeError` where Bun would carry on (`JSON.parse(...) as { id: string }` without an `id` throws `expected string at $.id`). Keep types honest: a handler without a `params` schema receives `Record<string, string>`, not `{ id: string }`; declare `params: { id: t.uuid() }` to get a typed, validated `id`. Plain `any` data compiles; it is the false claim that breaks.

**Generic classes are specialised per type argument.** `Box<string>` and `Box<unknown>` are different native types and a value cannot move between them (SC1090). The framework therefore keeps runtime values non-generic (`SchemaNode`, `ActionDef`, `ControllerDef`, `ModelDef`) and carries TypeScript types as phantom members:

```ts
export type Schema<T> = SchemaNode & { readonly __type?: () => T };
```

**Tagged templates cannot cross into a Node island.** Not a concern with `--node-islands=off`, but it is why Qala uses its own PostgreSQL client instead of `postgres` (which only runs as a Node island and is several times slower there). Not probed: it needs a Node island.

## No longer rules (compile on scriptc 0.4.16 and 0.4.17)

These were limits of earlier scriptc versions. They build and behave like Bun now; the framework's own code may still follow the older style.

- **`export default`** in your own files, and `import x from "./file"` of it (named, anonymous or `export default Box;`). Only default imports of *packages* still fail (above). `qala check` no longer reports QALA205.
- **Dynamic `import()`** of a project file.
- **Default parameters in an object literal of functions** (`const t = { s(x = 1) { ... } }`); class methods were always fine.
- **Untyped empty arrays** in typed slots (`{ items: [] }` where `items: Task[]`). `qala check` no longer reports QALA204.
- **`keyof Row` as a value type**, and **`unknown` or literal types as stored values** (the phantom is still wrapped in a function type in the framework, which costs nothing).
- **`void` as a type argument** of your own generic helpers (`run<void>(...)`); an action handler may return nothing and answers 204.
- **Generic functions**, including inference from object literals (`action`, `get`, `model`, `db.table`).

## Checking your code

```sh
qala check                            # warns about the pitfalls above (QALA2xx); warnings keep exit code 0
qala check --fix                      # rewrites them in app code (async overrides, abstract tokens, union factories,
                                      # default imports of packages, export * from a package)
bunx scriptc coverage .qala/main.ts   # what compiles statically, and why not
qala build                            # fails on anything that would need Node.js
```

Most of these rules never reach your code: dependency injection, providers, decoders and queries are generated with
the explicit types scriptc needs.
