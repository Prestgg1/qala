---
title: Agent evals
---

# Agent evals

Qala wants to be the backend framework coding agents succeed with most. `evals/` in the repository measures that: a
set of realistic tasks, each starting from a fresh `qala new` app, given to an agent as a plain-language prompt and
graded automatically — on Bun **and** as the native binary.

The numbers are for finding where agents fail (and fixing the docs, error messages and the generated `AGENTS.md`), and
for comparing stacks honestly. **Results depend on the agent, the model, its version and the prompt preamble**: rerun
them, with several repeats, before quoting them anywhere.

## Tasks

| id | the agent must |
|---|---|
| `crud-validation` | add a `products` resource: model with validation, unique `sku` (409), migration, filters, auth |
| `auth-endpoints` | add an `ADMIN_TOKEN` and an admin role; `GET /me`, and `GET /admin/stats` with 401 / 403 / 200 |
| `background-job` | add a `@qala/jobs` job with retries and a dead state, a worker in the app, enqueue and status endpoints |
| `migration-rollback` | add a column through a new migration whose `-- migrate:down` really undoes it |
| `sse-endpoint` | stream server-sent events at a fixed rate, validate the query, close the stream |
| `fix-native-build` | make `qala build` succeed for an app that only works on Bun, without changing its behaviour |

`bun evals/run.ts --list` prints them. Each task's prompt is `evals/tasks/<id>/prompt.md`; the runner prepends a short
preamble (dependencies are installed, `qala` is on PATH, a database is in `.env`, the result must pass `qala check` and
build natively).

## How a task is graded

The grader is deterministic: no LLM, only commands and HTTP requests (`evals/lib/grade.ts`).

1. `qala check --json` reports `"ok": true`.
2. **Bun**: a fresh database, `qala generate`, `qala migrate`, `bun .qala/main.ts`, then the task's HTTP checks
   (`evals/tasks/<id>/task.ts`).
3. `qala build` produces `dist/app` (a binary the agent left behind is deleted first).
4. **Native**: a fresh database, `qala migrate`, `dist/app`, the same HTTP checks.
5. The task's `after` checks, if any (e.g. `qala migrate:rollback` drops the new column and `qala migrate` adds it
   back).

A run passes when every step passes. The checks are hidden from the agent: they live in `evals/tasks/<id>/task.ts`,
outside the app directory, which is a temporary directory under the system temp folder.

## Running

Requirements: everything `qala build` needs (Bun, clang, `bun install` in the repo) and a PostgreSQL server where the
user may create databases. Every database the evals create is named `qala_eval_*` and dropped afterwards.

```sh
export QALA_EVAL_DATABASE_URL=postgres://qala:qala@localhost:5432/postgres   # the default

# Prove the graders: each reference solution passes, each untouched starting project fails. Runs in CI.
bun evals/run.ts --reference

# Run an agent: Claude Code, Codex, or any non-interactive command.
bun evals/run.ts --agent claude --repeat 3
bun evals/run.ts --agent codex --tasks crud-validation,sse-endpoint
bun evals/run.ts --agent 'my-agent --yes --prompt-file {prompt_file}' --timeout 900
```

| flag | |
|---|---|
| `--agent` | `claude` (`claude -p {prompt} --permission-mode acceptEdits` with `qala`, `bun` and `bunx` allowed), `codex` (`codex exec --full-auto {prompt}`), or a shell command template. Placeholders: `{prompt}` (shell-quoted), `{prompt_file}`, `{dir}` (the app), `{task}` (the task id). The command runs with the app as its working directory and `node_modules/.bin` (with `qala`) on PATH |
| `--reference` | apply `evals/tasks/<id>/solution/` instead of running an agent, and also grade the untouched starting project; exits 1 unless every solution passes and every starting project fails |
| `--tasks a,b` | a subset (default: all) |
| `--repeat N` | runs per task (default 1). Agents are not deterministic: use 3 or more for numbers you report |
| `--timeout S` | seconds the agent may run (default 1200); then its whole process group is killed and the grader runs on what is there |
| `--keep` | keep the app directories, to look at what the agent did |
| `--out dir` | report directory (default `evals/results/<timestamp>`, git-ignored) |

No secrets are stored or required by the runner. For the presets it checks that the CLI is installed and that
credentials exist (`ANTHROPIC_API_KEY` / `CLAUDE_CODE_OAUTH_TOKEN` or a logged-in `claude`; `OPENAI_API_KEY` or a
logged-in `codex`); if not, it says so and exits with code 2 without running anything.

`evals/agents/copy-reference.sh` is a fake agent that copies the reference solution and builds it once: use it to
test the runner itself (`--agent "sh $PWD/evals/agents/copy-reference.sh {task} {dir}"`).

On GitHub, the **Agent evals** workflow (`.github/workflows/evals.yml`) runs an agent on demand
(`workflow_dispatch`, with the `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` repository secrets). It never runs on pull
requests.

## Reading the results

`report.md` has one row per task:

| column | |
|---|---|
| pass rate | runs where every grading step passed |
| median agent time | wall time of the agent command |
| native builds (mean) | `scriptc build` invocations during the agent's run, directly or through `qala build` / `bun run build` (counted by shims on the app's `node_modules/.bin`) — how often the agent checked the native build |
| timeouts | runs stopped by `--timeout` |

`report.json` has every run: the agent's exit code, time and log file (`<task>-<run>.agent.log`), the `qala` commands
it ran, and each grading step with its time and, for a failure, the message (which HTTP check, which status, the
`qala build` / `qala check` output). Start there when a task fails often: a failure that is the framework's fault
(a confusing error, a missing doc, a rule agents keep breaking) is a bug to fix in Qala, not in the agent.

## Adding a task

1. `evals/tasks/<id>/prompt.md`: what to build, with an exact HTTP contract (paths, statuses, JSON shapes) so the
   checks can be deterministic. Describe behaviour, not implementation.
2. `evals/tasks/<id>/start/` (optional): files copied over the fresh `qala new` app, e.g. a deliberately broken
   feature.
3. `evals/tasks/<id>/solution/`: the reference solution, copied over the starting project.
4. `evals/tasks/<id>/task.ts`: `export const task: TaskSpec = { id, title, env?, test, after? }`. `test` gets an HTTP
   client and throws (`expectStatus`, `expectEqual`, … from `evals/lib/http.ts`) on a failure; it runs against Bun and
   against the native binary with a fresh database each time. Avoid timing-sensitive checks; poll with
   `eventually()` for asynchronous work.
5. Register it in `evals/lib/tasks.ts` and run `bun evals/run.ts --reference --tasks <id>`: the reference must pass
   and the starting project must fail.

## Comparing with other stacks

The task contracts are framework-neutral HTTP APIs, so the same `task.ts` checks can grade an Express or NestJS + `pg`
app. That comparison is not implemented yet: it needs a starting project and a reference solution per stack, and a
grader step list without `qala check` / `qala build` (the native steps would be replaced by the stack's own build).
Until then, publish only Qala-vs-Qala numbers (e.g. before and after a docs change, or across agents).
