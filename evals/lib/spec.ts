/** What a task is: its prompt (prompt.md next to task.ts), extra environment, and deterministic HTTP checks. */
import type { Http } from "./http";

export type GradeContext = {
  /** The app directory. */
  dir: string;
  /** "bun" (`bun .qala/main.ts`) or "native" (`dist/app`): the same checks run against both. */
  target: "bun" | "native";
  http: Http;
  /** The grader's database URL (a fresh database for each target). */
  databaseUrl: string;
  /** Runs a SQL query on the grader's database. */
  sql(query: string): Promise<Record<string, unknown>[]>;
  /** Runs `qala <args>` in the app directory with the grader's environment. */
  qala(args: string[]): { code: number; output: string };
};

export type TaskSpec = {
  /** Folder name under evals/tasks. */
  id: string;
  title: string;
  /** Extra variables written to .env and passed to the app (on top of PORT, DATABASE_URL, LOG_LEVEL, API_TOKEN). */
  env?: Record<string, string>;
  /** HTTP checks against the running app; throw (see lib/http.ts) to fail. */
  test(ctx: GradeContext): Promise<void>;
  /** Checks after both targets ran (e.g. migrate:rollback), against the database of the native run. */
  after?(ctx: GradeContext): Promise<void>;
};

/** The bearer token every app's API_TOKEN is set to while grading. */
export const API_TOKEN = "eval-api-token";
