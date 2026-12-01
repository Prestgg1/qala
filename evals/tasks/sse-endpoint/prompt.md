Add a server-sent events (SSE) endpoint.

`GET /ticks?count=N` (no authentication):

- `count` is an integer from 1 to 20, default 3. Anything else (0, 21, `abc`, 2.5) → 422 with a JSON error, not a stream.
- Responds 200 with `Content-Type: text/event-stream` and streams `count` events, **one every 50 ms** (the first
  immediately), then closes the stream. Event number `i` (1-based) is:

  ```
  id: <i>
  event: tick
  data: {"n":<i>}
  ```

- If the client disconnects early, stop the timer.
