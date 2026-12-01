import { expectEqual, expectStatus, expectTrue, obj } from "../../lib/http";
import { API_TOKEN, type TaskSpec } from "../../lib/spec";

export const task: TaskSpec = {
  id: "crud-validation",
  title: "CRUD resource with validation",
  async test({ http }) {
    const send = (method: string, path: string, body?: unknown) => http.request(method, path, { body, token: API_TOKEN });

    expectStatus(await http.get("/products"), 401, "GET /products without a token");
    expectStatus(await http.request("POST", "/products", { body: { sku: "A-1", name: "Mug", priceCents: 1999 } }), 401, "POST /products without a token");

    const created = await send("POST", "/products", { sku: "A-1", name: "Mug", priceCents: 1999 });
    expectStatus(created, 201, "POST /products");
    const mug = obj(created, "POST /products");
    expectTrue(typeof mug.id === "string" && /^[0-9a-f-]{36}$/.test(mug.id), `POST /products returns a UUID id, got ${JSON.stringify(mug.id)}`);
    expectEqual([mug.sku, mug.name, mug.priceCents, mug.inStock], ["A-1", "Mug", 1999, true], "POST /products body (sku, name, priceCents, inStock default)");
    expectTrue(typeof mug.createdAt === "string", "POST /products returns createdAt");

    for (const [body, why] of [
      [{ sku: "A-2", priceCents: 100 }, "missing name"],
      [{ sku: "A-2", name: "", priceCents: 100 }, "empty name"],
      [{ sku: "A-2", name: "x".repeat(101), priceCents: 100 }, "name over 100 characters"],
      [{ sku: "A-2", name: "Cup", priceCents: -1 }, "negative priceCents"],
      [{ sku: "A-2", name: "Cup", priceCents: 1.5 }, "non-integer priceCents"],
      [{ sku: "A-2", name: "Cup", priceCents: "100" }, "string priceCents"],
      [{ sku: "", name: "Cup", priceCents: 100 }, "empty sku"],
      [{ sku: "x".repeat(33), name: "Cup", priceCents: 100 }, "sku over 32 characters"],
    ] as const) {
      expectStatus(await send("POST", "/products", body), 422, `POST /products with ${why}`);
    }
    expectStatus(await send("POST", "/products", { sku: "A-1", name: "Other", priceCents: 5 }), 409, "POST /products with a duplicate sku");

    const shown = await send("GET", `/products/${mug.id}`);
    expectStatus(shown, 200, "GET /products/:id");
    expectEqual(obj(shown, "GET /products/:id").name, "Mug", "GET /products/:id name");
    expectStatus(await send("GET", "/products/7b0e1d1c-5a8e-4a63-9a43-2b1f0f9c0000"), 404, "GET /products/:id of a missing product");

    const patched = await send("PATCH", `/products/${mug.id}`, { priceCents: 2500 });
    expectStatus(patched, 200, "PATCH /products/:id");
    expectEqual([obj(patched, "PATCH").priceCents, obj(patched, "PATCH").name], [2500, "Mug"], "PATCH /products/:id changes only priceCents");
    expectStatus(await send("PATCH", `/products/${mug.id}`, { priceCents: -5 }), 422, "PATCH /products/:id with negative priceCents");

    expectStatus(await send("POST", "/products", { sku: "B-1", name: "Plate", priceCents: 0, inStock: false }), 201, "POST /products with inStock false");
    const all = obj(await send("GET", "/products"), "GET /products");
    expectEqual((all.meta as { total?: unknown } | undefined)?.total, 2, "GET /products meta.total");
    expectTrue(Array.isArray(all.data) && all.data.length === 2, "GET /products data has both products");
    const out = obj(await send("GET", "/products?inStock=false"), "GET /products?inStock=false");
    expectEqual(((out.data as { sku: string }[]) ?? []).map((p) => p.sku), ["B-1"], "GET /products?inStock=false");

    expectStatus(await send("DELETE", `/products/${mug.id}`), 204, "DELETE /products/:id");
    expectStatus(await send("GET", `/products/${mug.id}`), 404, "GET /products/:id after DELETE");
  },
};
