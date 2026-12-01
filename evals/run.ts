#!/usr/bin/env bun
/**
 * Qala agent evals. See docs/guide/evals.md.
 *
 *   bun evals/run.ts --reference [--tasks a,b]          prove the graders: reference solutions pass, starting projects fail
 *   bun evals/run.ts --agent claude [--tasks a,b] [--repeat N] [--timeout 900]
 *   bun evals/run.ts --agent 'my-agent --cwd {dir} {prompt}'
 *   bun evals/run.ts --list
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { checkServer, dropDatabase, recreateDatabase } from "./lib/db";
import { grade, type GradeResult } from "./lib/grade";
import { applyReference, createProject, REPO } from "./lib/project";
import { API_TOKEN, type TaskSpec } from "./lib/spec";
import { fullPrompt, TASKS } from "./lib/tasks";

const HELP = `Usage:
  bun evals/run.ts --reference [--tasks a,b] [--keep] [--out dir]
  bun evals/run.ts --agent <preset|template> [--tasks a,b] [--repeat N] [--timeout seconds] [--keep] [--out dir]
  bun evals/run.ts --list

--agent presets: ${"claude"} (Claude Code), ${"codex"} (Codex CLI), or any shell command template where
{prompt} is the shell-quoted prompt, {prompt_file} a file holding it, {dir} the app directory and {task} the task id. The command runs
non-interactively with the app directory as its working directory.
--timeout   seconds the agent may run (default 1200); the grader runs afterwards either way
--repeat    runs per task (default 1)
--keep      keep the temporary app directories
--out       report directory (default evals/results/<timestamp>)
Environment: QALA_EVAL_DATABASE_URL (default postgres://qala:qala@localhost:5432/postgres) — a server where this user
may create and drop databases; every database the evals create is named qala_eval_*.`;

type Preset = { template: string; bin: string; credentials: () => boolean; missing: string };
const PRESETS: Record<string, Preset> = {
  claude: {
    template: `claude -p {prompt} --permission-mode acceptEdits --allowedTools "Bash(qala:*)" "Bash(bun:*)" "Bash(bunx:*)" "Bash(ls:*)" "Bash(cat:*)"`,
    bin: "claude",
    credentials: () => process.env.ANTHROPIC_API_KEY !== undefined || process.env.CLAUDE_CODE_OAUTH_TOKEN !== undefined || existsSync(join(homedir(), ".claude/.credentials.json")),
    missing: "no Claude credentials: set ANTHROPIC_API_KEY (or CLAUDE_CODE_OAUTH_TOKEN), or log in with `claude` once",
  },
  codex: {
    template: "codex exec --full-auto {prompt}",
    bin: "codex",
    credentials: () => process.env.OPENAI_API_KEY !== undefined || existsSync(join(homedir(), ".codex/auth.json")),
    missing: "no Codex credentials: set OPENAI_API_KEY, or log in with `codex login` once",
  },
};

type Args = { reference: boolean; list: boolean; agent?: string; tasks?: string[]; repeat: number; timeout: number; keep: boolean; out?: string };

function parseArgs(argv: string[]): Args {
  const args: Args = { reference: false, list: false, repeat: 1, timeout: 1200, keep: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const value = (): string => {
      const v = argv[++i];
      if (v === undefined) usage(`${a} needs a value`);
      return v;
    };
    if (a === "--reference") args.reference = true;
    else if (a === "--list") args.list = true;
    else if (a === "--keep") args.keep = true;
    else if (a === "--agent") args.agent = value();
    else if (a === "--tasks") args.tasks = value().split(",").map((s) => s.trim()).filter((s) => s !== "");
    else if (a === "--repeat") args.repeat = positive(value(), a);
    else if (a === "--timeout") args.timeout = positive(value(), a);
    else if (a === "--out") args.out = value();
    else if (a === "--help" || a === "-h") {
      console.log(HELP);
      process.exit(0);
    } else usage(`unknown argument ${a}`);
  }
  if (!args.list && args.reference === (args.agent !== undefined)) usage("pass exactly one of --reference and --agent");
  return args;
}

function positive(v: string, name: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) usage(`${name} must be a positive integer`);
  return n;
}

function usage(message: string): never {
  console.error(`error: ${message}\n\n${HELP}`);
  process.exit(2);
}

type RunRow = {
  task: string;
  title: string;
  run: number;
  /** "agent": an agent's attempt. "start" / "reference": the untouched starting project / the reference solution. */
  mode: "agent" | "start" | "reference";
  /** reference mode: what the grader must say. */
  expected?: "pass" | "fail";
  pass: boolean;
  agent?: { command: string; exitCode: number | null; timedOut: boolean; ms: number; log: string };
  /** `scriptc build` invocations during the agent's run (through `qala build` or directly). */
  nativeBuilds?: number;
  qalaCommands?: string[];
  grade: GradeResult;
  dir?: string;
};

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (args.list) {
    for (const t of TASKS) console.log(`${t.id.padEnd(20)} ${t.title}`);
    return 0;
  }
  const unknown = (args.tasks ?? []).filter((id) => !TASKS.some((t) => t.id === id));
  if (unknown.length > 0) usage(`unknown task ${unknown.join(", ")} (bun evals/run.ts --list)`);
  const tasks = args.tasks === undefined ? TASKS : TASKS.filter((t) => args.tasks!.includes(t.id));

  let template = "";
  if (args.agent !== undefined) {
    const preset = PRESETS[args.agent];
    template = preset?.template ?? args.agent;
    const bin = preset?.bin ?? template.trim().split(/\s+/)[0]!;
    if (Bun.which(bin) === null && !existsSync(resolve(bin))) {
      console.log(`The agent command \`${bin}\` was not found on PATH: install it or pass another --agent. Nothing was run.`);
      return 2;
    }
    if (preset !== undefined && !preset.credentials()) {
      console.log(`${args.agent}: ${preset.missing}. Nothing was run.`);
      return 2;
    }
  }

  const pg = await checkServer();
  if (pg !== null) {
    console.error(pg);
    return 2;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const out = resolve(args.out ?? join(REPO, "evals/results", stamp));
  mkdirSync(out, { recursive: true });
  const rows: RunRow[] = [];

  for (const task of tasks) {
    if (args.reference) {
      rows.push(await referenceRun(task, "start", args.keep));
      rows.push(await referenceRun(task, "reference", args.keep));
    } else {
      for (let run = 1; run <= args.repeat; run++) rows.push(await agentRun(task, run, template, args, out));
    }
  }

  const report = { version: 1, createdAt: new Date().toISOString(), mode: args.reference ? "reference" : "agent", agent: args.agent ?? null, command: template || null, repeat: args.repeat, timeoutSeconds: args.timeout, environment: environment(), runs: rows };
  writeFileSync(join(out, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(out, "report.md"), markdown(report.mode, args.agent ?? null, template, rows));
  console.log(`\n${readFileSync(join(out, "report.md"), "utf8")}`);
  console.log(`Report: ${join(out, "report.json")} and report.md`);
  if (args.reference) return rows.every((r) => r.pass === (r.expected === "pass")) ? 0 : 1;
  return 0;
}

async function referenceRun(task: TaskSpec, mode: "start" | "reference", keep: boolean): Promise<RunRow> {
  const dir = join(mkdtempSync(join(tmpdir(), `qala-eval-${task.id}-`)), "app");
  console.log(`\n▶ ${task.id} (${mode === "start" ? "starting project: must fail" : "reference solution: must pass"})`);
  createProject(task, dir);
  if (mode === "reference") applyReference(task, dir);
  const result = await grade(task, dir, { failFast: mode === "start", log: (l) => console.log(l) });
  const expected = mode === "start" ? "fail" : "pass";
  const ok = result.pass === (expected === "pass");
  console.log(`  ${ok ? "✓" : "✗"} ${result.pass ? "passed" : "failed"} as ${ok ? "expected" : `UNEXPECTED (must ${expected})`}`);
  if (!keep) rmSync(join(dir, ".."), { recursive: true, force: true });
  return { task: task.id, title: task.title, run: 1, mode, expected, pass: result.pass, grade: result, dir: keep ? dir : undefined };
}

async function agentRun(task: TaskSpec, run: number, template: string, args: Args, out: string): Promise<RunRow> {
  const root = mkdtempSync(join(tmpdir(), `qala-eval-${task.id}-`));
  const dir = join(root, "app");
  console.log(`\n▶ ${task.id} run ${run}/${args.repeat}`);
  createProject(task, dir);
  // Outside the app directory, so the agent does not see it.
  const promptFile = join(root, "prompt.md");
  const commandLog = join(root, "commands.log");
  const prompt = fullPrompt(task);
  writeFileSync(promptFile, prompt);
  writeFileSync(commandLog, "");
  const db = `qala_eval_a${process.pid}_${task.id.replace(/-/g, "_")}_${run}`;
  const databaseUrl = await recreateDatabase(db);
  const env = { PORT: "3000", DATABASE_URL: databaseUrl, LOG_LEVEL: "info", API_TOKEN, ...(task.env ?? {}) };
  writeFileSync(join(dir, ".env"), `${Object.entries(env).map(([k, v]) => `${k}=${v}`).join("\n")}\n`);

  const command = template.replaceAll("{prompt_file}", sh(promptFile)).replaceAll("{prompt}", sh(prompt)).replaceAll("{dir}", sh(dir)).replaceAll("{task}", sh(task.id));
  const logFile = join(out, `${task.id}-${run}.agent.log`);
  console.log(`  agent: ${template}`);
  const agent = await runAgent(command, dir, { QALA_EVAL_LOG: commandLog, PATH: `${join(dir, "node_modules/.bin")}:${process.env.PATH ?? ""}` }, args.timeout * 1000, logFile);
  console.log(`  agent ${agent.timedOut ? "timed out" : `exited ${agent.exitCode}`} after ${(agent.ms / 1000).toFixed(0)}s`);
  await dropDatabase(db).catch(() => {});

  const commands = readFileSync(commandLog, "utf8").split("\n").filter((l) => l !== "");
  const nativeBuilds = commands.filter((l) => /^scriptc\s+build\b/.test(l)).length;
  const result = await grade(task, dir, { log: (l) => console.log(l) });
  console.log(`  ${result.pass ? "✓ PASS" : "✗ FAIL"}`);
  if (!args.keep) rmSync(root, { recursive: true, force: true });
  return {
    task: task.id,
    title: task.title,
    run,
    mode: "agent",
    pass: result.pass,
    agent: { command: template, exitCode: agent.exitCode, timedOut: agent.timedOut, ms: agent.ms, log: logFile },
    nativeBuilds,
    qalaCommands: commands.filter((l) => l.startsWith("qala ")),
    grade: result,
    dir: args.keep ? dir : undefined,
  };
}

function runAgent(command: string, cwd: string, extraEnv: Record<string, string>, timeoutMs: number, logFile: string): Promise<{ exitCode: number | null; timedOut: boolean; ms: number }> {
  const started = Date.now();
  const log: Buffer[] = [];
  return new Promise((resolveRun) => {
    // detached: its own process group, so a timeout kills the agent and everything it started.
    const child = spawn("sh", ["-c", command], { cwd, env: { ...process.env, ...extraEnv, CI: "1" }, stdio: ["ignore", "pipe", "pipe"], detached: true });
    child.stdout.on("data", (d: Buffer) => log.push(d));
    child.stderr.on("data", (d: Buffer) => log.push(d));
    let timedOut = false;
    const kill = (signal: NodeJS.Signals): void => {
      try {
        process.kill(-child.pid!, signal);
      } catch {
        // already gone
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill("SIGTERM");
      setTimeout(() => kill("SIGKILL"), 5000);
    }, timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      kill("SIGKILL"); // stray servers the agent left running
      writeFileSync(logFile, Buffer.concat(log));
      resolveRun({ exitCode: code, timedOut, ms: Date.now() - started });
    });
  });
}

function sh(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function environment(): Record<string, string> {
  const scriptc = JSON.parse(readFileSync(join(REPO, "node_modules/scriptc/package.json"), "utf8")) as { version: string };
  const core = JSON.parse(readFileSync(join(REPO, "packages/core/package.json"), "utf8")) as { version: string };
  return { bun: Bun.version, scriptc: scriptc.version, qalaCore: core.version, platform: `${process.platform}-${process.arch}` };
}

function markdown(mode: string, agent: string | null, template: string, rows: RunRow[]): string {
  const lines: string[] = [];
  const env = environment();
  lines.push(`# Qala evals: ${mode === "reference" ? "reference solutions" : `agent \`${agent}\``}`, "");
  lines.push(`${new Date().toISOString()} · Bun ${env.bun} · scriptc ${env.scriptc} · @qala/core ${env.qalaCore} · ${env.platform}`, "");
  if (mode === "agent") lines.push(`Command: \`${template}\``, "", "Results depend on the agent, the model and its version: reproduce them before quoting them.", "");
  if (mode === "reference") {
    lines.push("| task | starting project (must fail) | reference solution (must pass) | grade time |", "|---|---|---|---|");
    for (const id of [...new Set(rows.map((r) => r.task))]) {
      const start = rows.find((r) => r.task === id && r.mode === "start")!;
      const ref = rows.find((r) => r.task === id && r.mode === "reference")!;
      const failedAt = start.grade.steps.find((s) => !s.ok && s.skipped !== true)?.name ?? "—";
      lines.push(`| ${id} | ${start.pass ? "✗ passed" : `✓ failed at ${failedAt}`} | ${ref.pass ? "✓ passed" : `✗ failed at ${ref.grade.steps.find((s) => !s.ok)?.name}`} | ${secs(ref.grade.ms)} |`);
    }
  } else {
    lines.push("| task | pass rate | median agent time | native builds (mean) | timeouts |", "|---|---|---|---|---|");
    let passes = 0;
    for (const id of [...new Set(rows.map((r) => r.task))]) {
      const runs = rows.filter((r) => r.task === id);
      const passed = runs.filter((r) => r.pass).length;
      passes += passed;
      const times = runs.map((r) => r.agent!.ms).sort((a, b) => a - b);
      const builds = runs.reduce((n, r) => n + (r.nativeBuilds ?? 0), 0) / runs.length;
      lines.push(`| ${id} | ${passed}/${runs.length} (${Math.round((100 * passed) / runs.length)}%) | ${secs(times[Math.floor(times.length / 2)]!)} | ${builds.toFixed(1)} | ${runs.filter((r) => r.agent!.timedOut).length} |`);
    }
    lines.push(`| **all** | **${passes}/${rows.length} (${Math.round((100 * passes) / Math.max(rows.length, 1))}%)** | | | |`);
  }
  const failures = rows.filter((r) => (r.mode === "start" ? r.pass : !r.pass));
  if (failures.length > 0) {
    lines.push("", "## Failures", "");
    for (const r of failures) {
      const step = r.grade.steps.find((s) => !s.ok && s.skipped !== true);
      lines.push(`### ${r.task} (${r.mode} ${r.run})`, "", step === undefined ? "The starting project passed the grader: the task is not testing anything." : `Failed at **${step.name}**:`, "");
      if (step?.detail !== undefined) lines.push("```", step.detail.slice(0, 1500), "```", "");
    }
  }
  return `${lines.join("\n")}\n`;
}

function secs(ms: number): string {
  return `${(ms / 1000).toFixed(0)}s`;
}

process.exit(await main());
