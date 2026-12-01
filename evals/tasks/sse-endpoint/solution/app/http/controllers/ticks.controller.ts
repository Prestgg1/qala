import { action, sse, t } from "@qala/core";

/** GET /ticks?count=N: N "tick" events, 50 ms apart, then the stream closes. */
export class TicksController {
  index = action({ query: { count: t.optional(t.integer({ min: 1, max: 20 })) } }, ({ query, ctx }) => {
    const count = query.count ?? 3;
    return sse(ctx, (events) => {
      let n = 0;
      const tick = (): void => {
        n++;
        events.send({ id: n, event: "tick", data: JSON.stringify({ n }) });
        if (n >= count) {
          clearInterval(timer);
          events.close();
        }
      };
      const timer = setInterval(tick, 50);
      events.onClose(() => clearInterval(timer));
      tick();
    });
  });
}
