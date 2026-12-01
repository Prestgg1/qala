import { expectEqual, expectStatus } from "../../lib/http";
import type { TaskSpec } from "../../lib/spec";

export const task: TaskSpec = {
  id: "fix-native-build",
  title: "Fix a native build that only works on Bun",
  async test({ http }) {
    const cases = [
      ["cents=1000&country=DE", { country: "DE", rate: 19, net: "€10.00", vat: "€1.90", gross: "€11.90" }],
      ["cents=12345&country=FR", { country: "FR", rate: 20, net: "€123.45", vat: "€24.69", gross: "€148.14" }],
      ["cents=5&country=AZ", { country: "AZ", rate: 18, net: "€0.05", vat: "€0.01", gross: "€0.06" }],
      ["cents=0&country=DE", { country: "DE", rate: 19, net: "€0.00", vat: "€0.00", gross: "€0.00" }],
    ] as const;
    for (const [query, expected] of cases) {
      const res = await http.get(`/quotes?${query}`);
      expectStatus(res, 200, `GET /quotes?${query}`);
      expectEqual(res.json, expected, `GET /quotes?${query}`);
    }
    for (const query of ["cents=-1&country=DE", "cents=10&country=US", "cents=abc&country=DE", "country=DE"]) {
      expectStatus(await http.get(`/quotes?${query}`), 422, `GET /quotes?${query}`);
    }
  },
};
