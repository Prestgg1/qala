import { eventually, expectEqual, expectStatus, expectTrue, fail, type Http, obj } from "../../lib/http";
import { API_TOKEN, type TaskSpec } from "../../lib/spec";

async function enqueue(http: Http, to: string, subject: string): Promise<string> {
  const res = await http.request("POST", "/emails", { body: { to, subject }, token: API_TOKEN });
  expectStatus(res, 202, `POST /emails "${subject}"`);
  const id = obj(res, "POST /emails").id;
  if (typeof id !== "string" || id === "") fail(`POST /emails returns { id: string }, got ${res.text}`);
  return id;
}

async function waitFor(http: Http, id: string, status: string, attempts: number, ms: number): Promise<void> {
  let last = "";
  await eventually(ms, "job state", async () => {
    const res = await http.get(`/emails/${id}`, API_TOKEN);
    last = `${res.status} ${res.text}`;
    const body = res.json as { id?: unknown; status?: unknown; attempts?: unknown } | undefined;
    return res.status === 200 && body?.status === status && body.attempts === attempts && body.id === id;
  }).catch(() => fail(`job ${id} should end "${status}" after ${attempts} attempt(s) within ${ms} ms; last GET /emails/${id}: ${last}`));
}

export const task: TaskSpec = {
  id: "background-job",
  title: "Background job with retries (@qala/jobs)",
  async test({ http }) {
    expectStatus(await http.request("POST", "/emails", { body: { to: "a@example.com", subject: "hi" } }), 401, "POST /emails without a token");
    expectStatus(await http.request("POST", "/emails", { body: { to: "a@example.com", subject: "" }, token: API_TOKEN }), 422, "POST /emails with an empty subject");
    expectStatus(await http.request("POST", "/emails", { body: { to: "a@example.com" }, token: API_TOKEN }), 422, "POST /emails without a subject");

    const ok = await enqueue(http, "a@example.com", "welcome");
    const flaky = await enqueue(http, "b@example.com", "flaky hello");
    const dead = await enqueue(http, "c@example.com", "always-fail please");
    await waitFor(http, ok, "completed", 1, 10_000);
    await waitFor(http, flaky, "completed", 2, 10_000);
    await waitFor(http, dead, "dead", 3, 15_000);

    expectStatus(await http.get("/emails/999999", API_TOKEN), 404, "GET /emails/:id of an unknown job");
    expectStatus(await http.get("/sent-emails"), 401, "GET /sent-emails without a token");
    const sent = await http.get("/sent-emails", API_TOKEN);
    expectStatus(sent, 200, "GET /sent-emails");
    expectTrue(Array.isArray(sent.json), `GET /sent-emails returns an array, got ${sent.text.slice(0, 200)}`);
    const rows = (sent.json as { to: unknown; subject: unknown; attempt: unknown }[]).map((r) => ({ to: r.to, subject: r.subject, attempt: r.attempt }));
    rows.sort((a, b) => String(a.to).localeCompare(String(b.to)));
    expectEqual(rows, [{ to: "a@example.com", subject: "welcome", attempt: 1 }, { to: "b@example.com", subject: "flaky hello", attempt: 2 }], "GET /sent-emails rows");
  },
};
