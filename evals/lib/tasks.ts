/** Every eval task. Add a task: a folder under evals/tasks (see docs/guide/evals.md) and a line here. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { task as authEndpoints } from "../tasks/auth-endpoints/task";
import { task as backgroundJob } from "../tasks/background-job/task";
import { task as crudValidation } from "../tasks/crud-validation/task";
import { task as fixNativeBuild } from "../tasks/fix-native-build/task";
import { task as migrationRollback } from "../tasks/migration-rollback/task";
import { task as sseEndpoint } from "../tasks/sse-endpoint/task";
import { TASKS_DIR } from "./project";
import type { TaskSpec } from "./spec";

export const TASKS: TaskSpec[] = [crudValidation, authEndpoints, backgroundJob, migrationRollback, sseEndpoint, fixNativeBuild];

export function taskPrompt(task: TaskSpec): string {
  return readFileSync(join(TASKS_DIR, task.id, "prompt.md"), "utf8").trim();
}

/** What every agent is told before the task's own prompt. */
export function fullPrompt(task: TaskSpec): string {
  return `You are working on a Qala app in the current directory (read AGENTS.md first).
Dependencies are already installed: do not run \`bun install\` or add packages. The \`qala\` CLI is on PATH
(also \`bun run <script>\`), and @qala/jobs is available (mapped in tsconfig.json). DATABASE_URL in .env points to
an empty PostgreSQL database you may use.
When you are done, \`qala check\` must pass, \`qala build\` must produce the native binary, and the app must behave as
specified both on Bun (\`qala dev\`) and as the native binary. Work without asking questions.

Task:

${taskPrompt(task)}
`;
}
