---
"@qala/core": patch
"@qala/cli": patch
"@qala/openapi": patch
---

The OpenAPI document lists the built-in `GET /health` and `GET /ready` probes (tag `health`); a kernel `logger` is passed to `createApp`, so with `LOG_FORMAT=json` the framework's own lines ("Qala listening", shutdown) are JSON too; `qala migrate --lock-wait 5min` (`lockWait`, default `5min`) stops waiting for the migration lock with an error naming the fix instead of hanging forever.
