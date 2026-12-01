/**
 * The grader: deterministic, no LLM. For an app directory it checks, in order:
 *   1. `qala check --json` reports ok
 *   2. on Bun: fresh database, `qala migrate`, `bun .qala/main.ts`, the task's HTTP checks
 *   3. `qala build` produces a native binary
 *   4. native: fresh database, `qala migrate`, `dist/app`, the same HTTP checks
 *   5. the task's `after` checks (if any)
 * The task passes when every step passes.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dropDatabase, query, recreateDatabase } from "./db";
import { GradeFailure, Http } from "./http";
import { REPO } from "./project";
import { API_TOKEN, type GradeContext, type TaskSpec } from "./spec";

export type StepResult = { name: string; ok: boolean; ms: number; skipped?: boolean; detail?: string };
export type GradeResult = { pass: boolean; ms: number; steps: StepResult[] };

const CLI = join(REPO, "packages/cli/src/bin.ts");
let counter = 0;

/** `failFast`: stop at the first failing step (used to prove that a starting project fails). */
export async function grade(task: TaskSpec, dir: string, options: { failFast?: boolean; log?: (line: string) => void } = {}): Promise<GradeResult> {
  const started = Date.now();
  const steps: StepResult[] = [];
  const log = options.log ?? (() => {});
  const db = `qala_eval_g${process.pid}_${++counter}`;
  let stop = false;

  const step = async (name: string, run: () => Promise<void>, skip = false): Promise<boolean> => {
    if (stop || skip) {
      steps.push({ name, ok: false, ms: 0, skipped: true });
      return false;
    }
    const t0 = Date.now();
    try {
      await run();
      steps.push({ name, ok: true, ms: Date.now() - t0 });
      log(`  ✓ ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      return true;
    } catch (e) {
      const detail = e instanceof GradeFailure ? e.message : String((e as Error).stack ?? e);
      steps.push({ name, ok: false, ms: Date.now() - t0, detail: detail.slice(0, 4000) });
      log(`  ✗ ${name}: ${detail.split("\n").slice(0, 6).join("\n    ")}`);
      if (options.failFast === true) stop = true;
      return false;
    }
  };

  const port = await freePort();
  const env: Record<string, string> = { PORT: String(port), DATABASE_URL: "", LOG_LEVEL: "info", API_TOKEN, ...(task.env ?? {}) };
  const ctxFor = (target: "bun" | "native", databaseUrl: string): GradeContext => ({
    dir,
    target,
    databaseUrl,
    http: new Http(`http://127.0.0.1:${port}`),
    sql: (text) => query(databaseUrl, text),
    qala: (args) => qala(dir, args, { ...env, DATABASE_URL: databaseUrl }),
  });

  try {
    await step("qala check --json", async () => {
      const r = qala(dir, ["check", "--json"], env);
      let ok = false;
      try {
        ok = (JSON.parse(r.output.slice(r.output.indexOf("{"))) as { ok?: boolean }).ok === true;
      } catch {
        ok = false;
      }
      if (!ok || r.code !== 0) throw new GradeFailure(`qala check failed:\n${r.output}`);
    });

    let nativeCtx: GradeContext | null = null;
    for (const target of ["bun", "native"] as const) {
      if (target === "native") {
        const built = await step("qala build (native)", async () => {
          rmSync(join(dir, "dist"), { recursive: true, force: true }); // never grade a binary the agent left behind
          const r = qala(dir, ["build"], env, 600_000);
          if (r.code !== 0 || !existsSync(join(dir, "dist/app"))) throw new GradeFailure(`qala build failed:\n${tail(r.output)}`);
        });
        if (!built) {
          await step(`http (${target})`, async () => {}, true);
          continue;
        }
      }
      const url = await recreateDatabase(db);
      const ctx = ctxFor(target, url);
      if (target === "native") nativeCtx = ctx;
      await step(`http (${target})`, async () => {
        writeEnvFile(dir, { ...env, DATABASE_URL: url });
        const gen = qala(dir, ["generate"], { ...env, DATABASE_URL: url });
        if (gen.code !== 0) throw new GradeFailure(`qala generate failed:\n${tail(gen.output)}`);
        const mig = qala(dir, ["migrate"], { ...env, DATABASE_URL: url });
        if (mig.code !== 0) throw new GradeFailure(`qala migrate failed:\n${tail(mig.output)}`);
        const server = await startServer(dir, target, { ...env, DATABASE_URL: url }, port);
        try {
          await task.test(ctx);
        } finally {
          await server.stop();
        }
      });
    }

    if (task.after !== undefined) {
      const after = task.after;
      await step("after", async () => after(nativeCtx!), nativeCtx === null);
    }
  } finally {
    await dropDatabase(db).catch(() => {});
  }
  const pass = steps.every((s) => s.ok);
  return { pass, ms: Date.now() - started, steps };
}

function qala(dir: string, args: string[], env: Record<string, string>, timeout = 180_000): { code: number; output: string } {
  const r = spawnSync("bun", [CLI, ...args], { cwd: dir, env: { ...process.env, ...env, FORCE_COLOR: "0", NO_COLOR: "1" }, encoding: "utf8", timeout });
  return { code: r.status ?? -1, output: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error !== undefined ? `\n${r.error.message}` : ""}` };
}

function tail(text: string, lines = 40): string {
  return text.split("\n").slice(-lines).join("\n");
}

function writeEnvFile(dir: string, env: Record<string, string>): void {
  writeFileSync(join(dir, ".env"), `${Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n")}\n`);
}

async function freePort(): Promise<number> {
  const server = Bun.serve({ port: 0, fetch: () => new Response("") });
  const port = server.port!;
  server.stop(true);
  return port;
}

async function startServer(dir: string, target: "bun" | "native", env: Record<string, string>, port: number): Promise<{ stop(): Promise<void> }> {
  const [cmd, args] = target === "bun" ? ["bun", [".qala/main.ts"]] : [join(dir, "dist/app"), []];
  const child = spawn(cmd as string, args as string[], { cwd: dir, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", (d: Buffer) => (output += d.toString()));
  child.stderr.on("data", (d: Buffer) => (output += d.toString()));
  let exited = false;
  const exit = new Promise<void>((resolve) => child.on("exit", () => ((exited = true), resolve())));
  const stop = async (): Promise<void> => {
    if (exited) return;
    child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    await exit;
    clearTimeout(timer);
  };
  const end = Date.now() + 30_000;
  while (Date.now() < end) {
    if (exited) throw new GradeFailure(`the ${target} server exited during startup:\n${tail(output)}`);
    try {
      await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) });
      return { stop };
    } catch {
      await Bun.sleep(100);
    }
  }
  await stop();
  throw new GradeFailure(`the ${target} server did not answer on port ${port} within 30 s:\n${tail(output)}`);
}

