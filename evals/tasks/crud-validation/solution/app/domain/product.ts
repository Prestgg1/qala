import { model, t, type InferModel } from "@qala/core";

export const Product = model("products", {
  id: t.uuid().primary(),
  sku: t.string({ min: 1, max: 32 }).unique(),
  name: t.string({ min: 1, max: 100 }),
  priceCents: t.integer({ min: 0 }),
  inStock: t.boolean().default(true),
  createdAt: t.datetime().now(),
});
export type Product = InferModel<typeof Product>;
