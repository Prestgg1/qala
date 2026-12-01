import { model, t, type InferModel } from "@qala/core";

/** The "notes" table: row type, validation, decoders and migrations come from this one definition. */
export const Note = model("notes", {
  id: t.uuid().primary(),
  title: t.string({ min: 1, max: 200 }),
  done: t.boolean().default(false),
  priority: t.integer({ min: 0, max: 5 }).default(0),
  createdAt: t.datetime().now(),
});
export type Note = InferModel<typeof Note>;
