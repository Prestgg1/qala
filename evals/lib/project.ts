/** Creates a task's starting project: `qala new` + the task's `start/` overlay + a toolchain wired to this repo. */
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { scaffold } from "../../packages/cli/src/scaffold";
import type { TaskSpec } from "./spec";

export const REPO = resolve(import.meta.dir, "../..");
export const TASKS_DIR = join(REPO, "evals/tasks");
const CLI = join(REPO, "packages/cli/src/bin.ts");

/** Writes the starting project of `task` into `dir` (which must not exist or be empty). */
export function createProject(task: TaskSpec, dir: string): void {
  mkdirSync(dir, { recursive: true });
  scaffold(dir, { corePath: join(REPO, "packages/core/src/index.ts") });
  // @qala/jobs is "installed" in every starting project, mapped like @qala/core (scriptc compiles it from source).
  const tsconfigFile = join(dir, "tsconfig.json");
  const tsconfig = JSON.parse(readFileSync(tsconfigFile, "utf8")) as { compilerOptions: { paths: Record<string, string[]> } };
  tsconfig.compilerOptions.paths["@qala/jobs"] = [toRel(dir, join(REPO, "packages/jobs/src/index.ts"))];
  writeFileSync(tsconfigFile, `${JSON.stringify(tsconfig, null, 2)}\n`);
  overlay(join(TASKS_DIR, task.id, "start"), dir);
  linkToolchain(dir);
}

/** Copies every file under `from` (if it exists) over `dir`. */
export function overlay(from: string, dir: string): void {
  if (existsSync(from)) cpSync(from, dir, { recursive: true, force: true });
}

/** The task's checked-in reference solution, applied on top of its starting project. */
export function applyReference(task: TaskSpec, dir: string): void {
  const from = join(TASKS_DIR, task.id, "solution");
  if (!existsSync(from)) throw new Error(`evals/tasks/${task.id}/solution is missing: add the reference solution's files there`);
  overlay(from, dir);
}

/**
 * node_modules for the app: symlinks to this repo's dev tools (typescript, @types, scriptc) and shims on
 * node_modules/.bin. `qala` and `scriptc` append each call to $QALA_EVAL_LOG (a file outside the project) so the
 * runner can count native build attempts.
 */
function linkToolchain(dir: string): void {
  const modules = join(dir, "node_modules");
  const bin = join(modules, ".bin");
  mkdirSync(bin, { recursive: true });
  for (const entry of readdirSync(join(REPO, "node_modules"))) {
    if (entry.startsWith(".")) continue;
    symlinkSync(join(REPO, "node_modules", entry), join(modules, entry));
  }
  const log = '[ -n "$QALA_EVAL_LOG" ] && printf "%s\\n" "$(basename "$0") $*" >> "$QALA_EVAL_LOG"';
  shim(join(bin, "qala"), `${log}\nexec bun ${q(CLI)} "$@"`);
  shim(join(bin, "scriptc"), `${log}\nexec ${q(join(REPO, "node_modules/.bin/scriptc"))} "$@"`);
  shim(join(bin, "tsc"), `exec ${q(join(REPO, "node_modules/.bin/tsc"))} "$@"`);
}

function shim(file: string, body: string): void {
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
}

function q(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function toRel(from: string, to: string): string {
  const r = relative(from, to);
  return r.startsWith(".") ? r : `./${r}`;
}
