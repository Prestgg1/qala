import { expectEqual, expectStatus, expectTrue, fail, obj } from "../../lib/http";
import { API_TOKEN, type GradeContext, type TaskSpec } from "../../lib/spec";

async function columns(ctx: GradeContext): Promise<string[]> {
  const rows = await ctx.sql("select column_name from information_schema.columns where table_schema = 'public' and table_name = 'notes' order by column_name");
  return rows.map((r) => String(r.column_name));
}

export const task: TaskSpec = {
  id: "migration-rollback",
  title: "Migration with rollback (add a column)",
  async test({ http }) {
    const post = (body: unknown) => http.request("POST", "/notes", { body, token: API_TOKEN });
    const high = await post({ title: "urgent", priority: 3 });
    expectStatus(high, 201, "POST /notes with priority 3");
    expectEqual(obj(high, "POST /notes").priority, 3, "POST /notes priority");
    const plain = await post({ title: "later" });
    expectStatus(plain, 201, "POST /notes without priority");
    expectEqual(obj(plain, "POST /notes").priority, 0, "POST /notes default priority");
    for (const [priority, why] of [[6, "6"], [-1, "-1"], [2.5, "2.5"], ["2", '"2"']] as const) {
      expectStatus(await post({ title: "x", priority }), 422, `POST /notes with priority ${why}`);
    }
    const id = obj(plain, "POST /notes").id as string;
    const patched = await http.request("PATCH", `/notes/${id}`, { body: { priority: 5 }, token: API_TOKEN });
    expectStatus(patched, 200, "PATCH /notes/:id priority 5");
    expectEqual(obj(patched, "PATCH").priority, 5, "PATCH /notes/:id priority");
    expectStatus(await http.request("PATCH", `/notes/${id}`, { body: { priority: 9 }, token: API_TOKEN }), 422, "PATCH /notes/:id priority 9");
    const filtered = obj(await http.get("/notes?priority=3", API_TOKEN), "GET /notes?priority=3");
    expectTrue(Array.isArray(filtered.data), "GET /notes?priority=3 returns { data: [...] }");
    expectEqual((filtered.data as { title: string }[]).map((n) => n.title), ["urgent"], "GET /notes?priority=3 titles");
  },
  async after(ctx) {
    expectTrue((await columns(ctx)).includes("priority"), "notes.priority exists after qala migrate");
    const down = ctx.qala(["migrate:rollback"]);
    if (down.code !== 0) fail(`qala migrate:rollback failed:\n${down.output}`);
    const after = await columns(ctx);
    if (after.length === 0) fail("qala migrate:rollback dropped the notes table: only the new migration may be undone");
    expectTrue(!after.includes("priority"), `qala migrate:rollback leaves notes.priority in place (columns: ${after.join(", ")})`);
    expectEqual(after, ["created_at", "done", "id", "title"], "notes columns after rollback");
    const up = ctx.qala(["migrate"]);
    if (up.code !== 0) fail(`qala migrate after the rollback failed:\n${up.output}`);
    expectTrue((await columns(ctx)).includes("priority"), "qala migrate after the rollback adds notes.priority again");
  },
};
