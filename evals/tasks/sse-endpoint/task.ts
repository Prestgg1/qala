import { expectEqual, expectStatus, expectTrue, fail } from "../../lib/http";
import type { TaskSpec } from "../../lib/spec";

type Event = { id?: string; event?: string; data: string };

/** Parses an event stream (comments and retry lines ignored). */
function parse(text: string): Event[] {
  const events: Event[] = [];
  for (const block of text.replace(/\r\n?/g, "\n").split("\n\n")) {
    const e: Event = { data: "" };
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line === "" || line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
      if (field === "data") data.push(value);
      else if (field === "id") e.id = value;
      else if (field === "event") e.event = value;
    }
    if (data.length > 0 || e.id !== undefined || e.event !== undefined) {
      e.data = data.join("\n");
      events.push(e);
    }
  }
  return events;
}

export const task: TaskSpec = {
  id: "sse-endpoint",
  title: "Server-sent events endpoint",
  async test({ http }) {
    for (const count of [5, undefined]) {
      const path = count === undefined ? "/ticks" : `/ticks?count=${count}`;
      const started = Date.now();
      const res = await fetch(http.base + path, { signal: AbortSignal.timeout(10_000) });
      expectStatus({ status: res.status, headers: res.headers, text: "", json: undefined }, 200, `GET ${path}`);
      expectTrue((res.headers.get("content-type") ?? "").startsWith("text/event-stream"), `GET ${path} content-type is text/event-stream, got ${res.headers.get("content-type")}`);
      // The body only ends when the server closes the stream.
      const text = await res.text().catch((e: Error) => fail(`GET ${path}: the stream did not end within 10 s (${e.message})`));
      const elapsed = Date.now() - started;
      const n = count ?? 3;
      const events = parse(text);
      expectEqual(
        events.map((e) => ({ id: e.id, event: e.event, data: e.data })),
        Array.from({ length: n }, (_, i) => ({ id: String(i + 1), event: "tick", data: JSON.stringify({ n: i + 1 }) })),
        `GET ${path} events`,
      );
      expectTrue(elapsed >= (n - 1) * 35, `GET ${path}: ${n} events one every 50 ms take at least ${(n - 1) * 50} ms, the stream ended after ${elapsed} ms`);
    }
    for (const bad of ["0", "21", "abc", "2.5"]) {
      const res = await http.get(`/ticks?count=${bad}`);
      expectStatus(res, 422, `GET /ticks?count=${bad}`);
      expectTrue((res.headers.get("content-type") ?? "").includes("json"), `GET /ticks?count=${bad} answers with a JSON error`);
    }
  },
};
