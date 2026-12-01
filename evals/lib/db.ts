/** Throwaway databases on the server named by QALA_EVAL_DATABASE_URL. Every database the evals touch is qala_eval_*. */
import { SQL } from "bun";

export const ADMIN_URL = process.env.QALA_EVAL_DATABASE_URL ?? "postgres://qala:qala@localhost:5432/postgres";

export function databaseUrl(name: string): string {
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  return url.toString();
}

function guard(name: string): void {
  if (!/^qala_eval_[a-z0-9_]+$/.test(name)) throw new Error(`refusing to touch database ${name}: eval databases are named qala_eval_*`);
}

export async function recreateDatabase(name: string): Promise<string> {
  guard(name);
  const sql = new SQL(ADMIN_URL);
  try {
    await sql.unsafe(`drop database if exists ${name} with (force)`);
    await sql.unsafe(`create database ${name}`);
  } finally {
    await sql.close();
  }
  return databaseUrl(name);
}

export async function dropDatabase(name: string): Promise<void> {
  guard(name);
  const sql = new SQL(ADMIN_URL);
  try {
    await sql.unsafe(`drop database if exists ${name} with (force)`);
  } finally {
    await sql.close();
  }
}

export async function query(url: string, text: string): Promise<Record<string, unknown>[]> {
  const sql = new SQL(url);
  try {
    return (await sql.unsafe(text)) as Record<string, unknown>[];
  } finally {
    await sql.close();
  }
}

/** null when PostgreSQL answers, else a message saying how to fix it. */
export async function checkServer(): Promise<string | null> {
  try {
    await query(ADMIN_URL, "select 1");
    return null;
  } catch (e) {
    return `PostgreSQL is not reachable at ${new URL(ADMIN_URL).host} (${(e as Error).message}). Set QALA_EVAL_DATABASE_URL to a server where this user may create databases.`;
  }
}
