import { expectEqual, expectStatus } from "../../lib/http";
import { API_TOKEN, type TaskSpec } from "../../lib/spec";

const ADMIN_TOKEN = "eval-admin-token";

export const task: TaskSpec = {
  id: "auth-endpoints",
  title: "Auth-protected endpoints with an admin role",
  env: { ADMIN_TOKEN },
  async test({ http }) {
    expectStatus(await http.get("/me"), 401, "GET /me anonymous");
    expectStatus(await http.get("/me", "wrong-token"), 401, "GET /me with an unknown token");
    const me = await http.get("/me", API_TOKEN);
    expectStatus(me, 200, "GET /me with API_TOKEN");
    expectEqual(me.json, { name: "api", isAdmin: false }, "GET /me with API_TOKEN");
    const admin = await http.get("/me", ADMIN_TOKEN);
    expectStatus(admin, 200, "GET /me with ADMIN_TOKEN");
    expectEqual(admin.json, { name: "admin", isAdmin: true }, "GET /me with ADMIN_TOKEN");

    for (const [token, done] of [[API_TOKEN, false], [ADMIN_TOKEN, true], [API_TOKEN, true]] as const) {
      expectStatus(await http.request("POST", "/notes", { body: { title: "n", done }, token }), 201, "POST /notes");
    }

    expectStatus(await http.get("/admin/stats"), 401, "GET /admin/stats anonymous");
    expectStatus(await http.get("/admin/stats", API_TOKEN), 403, "GET /admin/stats as a non-admin");
    const stats = await http.get("/admin/stats", ADMIN_TOKEN);
    expectStatus(stats, 200, "GET /admin/stats as admin");
    expectEqual(stats.json, { notes: 3, done: 2 }, "GET /admin/stats body");
  },
};
