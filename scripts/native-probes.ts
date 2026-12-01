/**
 * Re-verifies the scriptc rules in docs/guide/native.md (and the app AGENTS.md template, packages/cli/src/agents.ts):
 * each probe is a tiny program built with `scriptc build --node-islands=off` and run; its output is compared with
 * what Bun prints. A probe either "compiles" (builds and prints the same as Bun) or "breaks" (build fails, or the
 * binary fails or prints something else). `expect` is what the docs currently say; a mismatch exits 1, so a scriptc
 * bump that changes a rule shows up in CI and the docs can be updated.
 *
 *   bun scripts/native-probes.ts            # all probes, table on stdout
 *   bun scripts/native-probes.ts --json     # machine-readable result
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

type Probe = { id: string; rule: string; expect: "compiles" | "breaks"; files: Record<string, string> };

const PROBES: Probe[] = [
  {
    id: "default-import-package",
    rule: "default import of a package (import path from \"node:path\")",
    expect: "breaks",
    files: { "probe.ts": `import path from "node:path";\nconsole.log(path.join("a", "b"));\n` },
  },
  {
    id: "default-export",
    rule: "export default in a project file, imported by default",
    expect: "compiles",
    files: {
      "lib.ts": `export default function seven(): number { return 7; }\n`,
      "probe.ts": `import seven from "./lib";\nconsole.log(seven());\n`,
    },
  },
  {
    id: "default-export-anonymous",
    rule: "export default of an anonymous function and of a class by name (export default Box;)",
    expect: "compiles",
    files: {
      "fn.ts": `export default function (): number { return 2; }\n`,
      "box.ts": `class Box { n = 1; }\nexport default Box;\n`,
      "probe.ts": `import two from "./fn";\nimport Box from "./box";\nconst b: Box = new Box();\nconsole.log(two(), b.n);\n`,
    },
  },
  {
    id: "default-import-namespace",
    rule: "namespace import of a package (import * as path from \"node:path\")",
    expect: "compiles",
    files: { "probe.ts": `import * as path from "node:path";\nconsole.log(path.join("a", "b"));\n` },
  },
  {
    id: "export-star-package",
    rule: "export * from a package",
    expect: "breaks",
    files: {
      "lib.ts": `export * from "node:path";\n`,
      "probe.ts": `import { join } from "./lib";\nconsole.log(join("a", "b"));\n`,
    },
  },
  {
    id: "dynamic-import",
    rule: "dynamic import()",
    expect: "compiles",
    files: {
      "lib.ts": `export const x = 42;\n`,
      "probe.ts": `async function main(): Promise<void> { const m = await import("./lib"); console.log(m.x); }\nmain();\n`,
    },
  },
  {
    id: "object-literal-default-param",
    rule: "object literal of functions with a default parameter",
    expect: "compiles",
    files: {
      "probe.ts": `const t = { s(x: number = 1): number { return x; } };\nconsole.log(t.s(), t.s(2));\n`,
    },
  },
  {
    id: "async-abstract-override",
    rule: "async method overriding an abstract method",
    expect: "breaks",
    files: {
      "probe.ts": `abstract class Repo { abstract find(id: string): Promise<string>; }
class Pg extends Repo { async find(id: string): Promise<string> { return "found " + id; } }
async function main(): Promise<void> { const r: Repo = new Pg(); console.log(await r.find("a")); }
main();
`,
    },
  },
  {
    id: "cast-into-union",
    rule: "cast into a union without narrowing (x as Row inside Row | null)",
    expect: "breaks",
    files: {
      "probe.ts": `type Row = { id: string };
const m = new Map<string, Row | null>();
m.set("a", null);
const raw: Row | null | undefined = m.get("a");
const row: Row | null = raw as Row;
console.log(row === null ? "null" : row.id);
`,
    },
  },
  {
    id: "keyof-value",
    rule: "keyof Row as a value type",
    expect: "compiles",
    files: {
      "probe.ts": `type Row = { id: string; n: number };
function pick(k: keyof Row): string { return String(k); }
console.log(pick("id"), pick("n"));
`,
    },
  },
  {
    id: "generic-class-variance",
    rule: "a value moving between specialisations of a generic class (Box<string> -> Box<unknown>)",
    expect: "breaks",
    files: {
      "probe.ts": `class Box<T> { constructor(readonly v: T) {} }
function show(b: Box<unknown>): string { return String(b.v); }
const b = new Box<string>("x");
console.log(show(b));
`,
    },
  },
  {
    id: "unknown-stored-value",
    rule: "unknown and literal types as stored values (phantom members)",
    expect: "compiles",
    files: {
      "probe.ts": `class Holder { readonly t?: unknown; readonly l: "a" | "b" = "a"; constructor(readonly v: unknown) {} }
type S<T> = { kind: string; readonly __type?: T };
const s: S<"lit"> = { kind: "y" };
const h = new Holder(3);
console.log(typeof h.v, h.l, s.kind);
`,
    },
  },
  {
    id: "empty-array-typed-slot",
    rule: "untyped empty array literal in a typed object slot",
    expect: "compiles",
    files: {
      "probe.ts": `type Task = { id: string };
type Page = { items: Task[]; total: number };
function page(): Page { return { items: [], total: 0 }; }
const p = page();
p.items.push({ id: "a" });
console.log(p.items.length, p.items[0]!.id);
`,
    },
  },
  {
    id: "abstract-token-no-type-arg",
    rule: "abstract DI token without an explicit type argument (singleton(X, ...))",
    expect: "breaks",
    files: {
      "probe.ts": `abstract class Repo { abstract n(): number; }
class Pg extends Repo { n(): number { return 3; } }
function singleton<T>(token: abstract new (...a: never[]) => T, f: () => T): T { return f(); }
const r = singleton(Repo, () => new Pg());
console.log(r.n());
`,
    },
  },
  {
    id: "union-factory",
    rule: "provider factory returning a union of implementations",
    expect: "breaks",
    files: {
      "probe.ts": `abstract class Repo { abstract n(): number; }
class Pg extends Repo { n(): number { return 3; } }
class Mem extends Repo { n(): number { return 4; } }
function singleton<T>(token: abstract new (...a: never[]) => T, f: () => T): T { return f(); }
const flag = process.argv.length > 99;
const r = singleton<Repo>(Repo, () => (flag ? new Mem() : new Pg()));
console.log(r.n());
`,
    },
  },
  {
    id: "fixed-forms",
    rule: "what qala check --fix writes for QALA201-203 (positive control)",
    expect: "compiles",
    files: {
      "probe.ts": `abstract class Repo { abstract n(): Promise<number>; }
class Pg extends Repo { n(): Promise<number> { return this.nAsync(); } private async nAsync(): Promise<number> { return 3; } }
class Mem extends Repo { n(): Promise<number> { return Promise.resolve(4); } }
function singleton<T>(token: abstract new (...a: never[]) => T, f: () => T): T { return f(); }
const flag = process.argv.length > 99;
const r = singleton<Repo>(Repo, (): Repo => (flag ? new Mem() : new Pg()));
r.n().then((v) => console.log(v));
`,
    },
  },
  {
    id: "dishonest-type",
    rule: "a value claiming a type it does not have (JSON.parse(...) as { id: string })",
    expect: "breaks",
    files: {
      "probe.ts": `type T = { id: string };
const x = JSON.parse('{"other":1}') as T;
console.log(typeof x.id);
`,
    },
  },
  {
    id: "any-data",
    rule: "any-shaped data (const d: any = JSON.parse(...))",
    expect: "compiles",
    files: {
      "probe.ts": `const d: any = JSON.parse('{"a":1,"b":[2,3]}');\nconsole.log(d.a + d.b[1]);\n`,
    },
  },
  {
    id: "void-type-argument",
    rule: "void as a type argument of a generic helper",
    expect: "compiles",
    files: {
      "probe.ts": `function run<T>(f: () => T): T { return f(); }
run<void>(() => { console.log("ran"); });
console.log("ok");
`,
    },
  },
  {
    id: "generic-function-inference",
    rule: "generic functions inferring from object literals (positive control)",
    expect: "compiles",
    files: {
      "probe.ts": `function def<T extends { name: string }>(o: T): T { return o; }
const a = def({ name: "x", n: 2 });
console.log(a.name, a.n);
`,
    },
  },
  {
    id: "class-method-default-param",
    rule: "class method with a default parameter (positive control)",
    expect: "compiles",
    files: {
      "probe.ts": `class B { s(x: number = 1): number { return x; } }\nconst t = new B();\nconsole.log(t.s(), t.s(2));\n`,
    },
  },
];

type Result = { id: string; rule: string; expect: Probe["expect"]; actual: Probe["expect"]; detail: string };

const repo = resolve(import.meta.dir, "..");
const scriptc = process.env.SCRIPTC ?? join(repo, "node_modules", ".bin", "scriptc");

function version(): string {
  const r = spawnSync(scriptc, ["--version"], { encoding: "utf8" });
  return (r.stdout ?? "").trim() || "unknown";
}

function firstLine(s: string): string {
  return (s.split("\n").find((l) => /error|SC\d{4}|TypeError|panic/i.test(l)) ?? s.split("\n").find((l) => l.trim() !== "") ?? "").trim().slice(0, 160);
}

function runProbe(p: Probe): Result {
  const dir = mkdtempSync(join(tmpdir(), `qala-probe-${p.id}-`));
  const base = { id: p.id, rule: p.rule, expect: p.expect };
  try {
    for (const [name, text] of Object.entries(p.files)) writeFileSync(join(dir, name), text);
    const bun = spawnSync(process.execPath, ["probe.ts"], { cwd: dir, encoding: "utf8", timeout: 30_000 });
    const want = (bun.stdout ?? "").trim();
    const build = spawnSync(scriptc, ["build", "probe.ts", "--node-islands=off", "-o", "out"], { cwd: dir, encoding: "utf8", timeout: 300_000 });
    if (build.status !== 0) return { ...base, actual: "breaks", detail: `build: ${firstLine(`${build.stderr}\n${build.stdout}`)}` };
    const run = spawnSync(join(dir, "out"), [], { cwd: dir, encoding: "utf8", timeout: 30_000 });
    const got = (run.stdout ?? "").trim();
    if (run.status !== 0) return { ...base, actual: "breaks", detail: `run (exit ${run.status}): ${firstLine(`${run.stderr}\n${run.stdout}`)}` };
    if (got !== want) return { ...base, actual: "breaks", detail: `output ${JSON.stringify(got)}, Bun printed ${JSON.stringify(want)}` };
    return { ...base, actual: "compiles", detail: `prints ${JSON.stringify(got)} like Bun` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const json = process.argv.includes("--json");
const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const v = version();
const results = PROBES.filter((p) => only.length === 0 || only.includes(p.id)).map((p) => {
  const r = runProbe(p);
  if (!json) console.log(`${r.actual === r.expect ? "ok  " : "DIFF"} ${r.id.padEnd(30)} ${r.actual.padEnd(9)} ${r.detail}`);
  return r;
});
const drift = results.filter((r) => r.actual !== r.expect);
if (json) console.log(JSON.stringify({ scriptc: v, results }, null, 2));
else {
  console.log(`\nscriptc ${v}: ${results.length - drift.length}/${results.length} probes match docs/guide/native.md`);
  if (drift.length > 0) console.log(`Update docs/guide/native.md, packages/cli/src/agents.ts and the expectations in scripts/native-probes.ts for: ${drift.map((d) => d.id).join(", ")}`);
}
process.exit(drift.length === 0 ? 0 : 1);
