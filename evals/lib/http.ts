/** A tiny HTTP client and assertions for graders: no test framework, deterministic messages. */
export type Res = { status: number; headers: Headers; text: string; json: unknown };

export class Http {
  constructor(readonly base: string) {}

  async request(method: string, path: string, options: { body?: unknown; token?: string; headers?: Record<string, string> } = {}): Promise<Res> {
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.token !== undefined) headers.authorization = `Bearer ${options.token}`;
    let body: string | undefined;
    if (options.body !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(options.body);
    }
    const res = await fetch(this.base + path, { method, headers, body, signal: AbortSignal.timeout(15_000) });
    const text = await res.text();
    let json: unknown;
    try {
      json = text === "" ? undefined : JSON.parse(text);
    } catch {
      json = undefined;
    }
    return { status: res.status, headers: res.headers, text, json };
  }

  get(path: string, token?: string): Promise<Res> {
    return this.request("GET", path, { token });
  }
}

export class GradeFailure extends Error {}

export function fail(message: string): never {
  throw new GradeFailure(message);
}

export function expectStatus(res: Res, status: number, what: string): void {
  if (res.status !== status) fail(`${what}: expected HTTP ${status}, got ${res.status}: ${res.text.slice(0, 300)}`);
}

export function expectEqual(actual: unknown, expected: unknown, what: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

export function expectTrue(cond: boolean, what: string): void {
  if (!cond) fail(what);
}

/** The JSON body as an object (fails otherwise). */
export function obj(res: Res, what: string): Record<string, unknown> {
  if (typeof res.json !== "object" || res.json === null || Array.isArray(res.json)) fail(`${what}: expected a JSON object, got ${res.text.slice(0, 300)}`);
  return res.json as Record<string, unknown>;
}

/** Polls `probe` until it returns true or `ms` pass. */
export async function eventually(ms: number, what: string, probe: () => Promise<boolean>): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await probe()) return;
    await Bun.sleep(200);
  }
  fail(`${what} (waited ${ms} ms)`);
}
